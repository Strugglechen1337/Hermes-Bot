import { execFile } from "node:child_process";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ServerConfig } from "./config.js";
import { getPushDataDir, verifyHermesSession } from "./push.js";
import { isSameOriginRequest } from "./security.js";
import { getSharedRoot } from "./sharedFiles.js";

const execFileAsync = promisify(execFile);

/**
 * Daily backup of what only lives in this app: the shared folder (without its trash) and the app data
 * (push registrations, preferences, bookmarks, reactions, saved pages). One .tgz per day, mode 0600 in a
 * private folder, the newest 7 are kept. The Hermes chats themselves belong to Hermes and are not part of it.
 * Restore: `tar xzf <archive> -C <folder>` (see docs/INSTALL.md).
 */
export const KEEP_ARCHIVES = 7;
const RUN_EVERY_MS = 23 * 60 * 60 * 1000;

export function backupDir(): string {
  const configured = process.env.HERMES_POCKET_BACKUP_DIR?.trim();
  return configured ? path.resolve(configured) : path.join(os.homedir(), "hermes-pocket-data-backups");
}

export interface BackupStatus {
  at: number | null;
  file: string | null;
  bytes: number | null;
  ok: boolean;
  error?: string;
  count: number;
  /** Files listed when the new archive was read back (`tar -tzf`); absent for states written before v4.57.0. */
  entries?: number;
}

/**
 * Reads a finished archive back (`tar -tzf`) so a broken or truncated file is reported as a failed
 * backup instead of being kept as a silent "ok". Returns the number of listed entries.
 */
export async function verifyArchive(dir: string, file: string): Promise<number> {
  const opts = { cwd: dir, timeout: 120_000, maxBuffer: 64 * 1024 * 1024 };
  let stdout: string;
  try {
    ({ stdout } = await execFileAsync("tar", ["-tzf", file], opts));
  } catch {
    if (process.platform !== "win32") throw new Error("Archiv nicht lesbar");
    try {
      ({ stdout } = await execFileAsync("tar", ["--force-local", "-tzf", file], opts));
    } catch {
      throw new Error("Archiv nicht lesbar");
    }
  }
  const entries = stdout.split(/\r?\n/).filter((l) => l.trim()).length;
  if (entries === 0) throw new Error("Archiv ist leer");
  return entries;
}

function statePath(dir = backupDir()): string {
  return path.join(dir, "last-backup.json");
}

function listArchives(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => /^hermes-pocket-data-\d{8}-\d{6}\.tgz$/.test(f))
      .sort();
  } catch {
    return [];
  }
}

export function getBackupStatus(dir = backupDir()): BackupStatus {
  const count = listArchives(dir).length;
  try {
    const s = JSON.parse(fs.readFileSync(statePath(dir), "utf8")) as Partial<BackupStatus>;
    return {
      at: typeof s.at === "number" ? s.at : null,
      file: typeof s.file === "string" ? s.file : null,
      bytes: typeof s.bytes === "number" ? s.bytes : null,
      ok: s.ok !== false,
      ...(typeof s.error === "string" ? { error: s.error } : {}),
      ...(typeof s.entries === "number" ? { entries: s.entries } : {}),
      count,
    };
  } catch {
    return { at: null, file: null, bytes: null, ok: true, count };
  }
}

function stamp(now: number): string {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/**
 * The bots' own settings (config, personality, profile pictures) are cheap to lose and annoying to rebuild,
 * so a second small archive keeps them. Credentials (auth.json, .env) are deliberately left out.
 */
export function hermesConfigMembers(home: string): string[] {
  const out: string[] = [];
  const add = (rel: string) => {
    if (fs.existsSync(path.join(home, rel))) out.push(rel);
  };
  add("config.yaml");
  add("SOUL.md");
  try {
    for (const p of fs.readdirSync(path.join(home, "profiles"))) {
      add(`profiles/${p}/config.yaml`);
      add(`profiles/${p}/SOUL.md`);
      add(`profiles/${p}/assets`);
    }
  } catch {
    // no profiles
  }
  return out;
}

/** Blanks the value of any key that looks like a credential (api_key, token, secret, password, authorization). */
export function redactConfigSecrets(text: string): string {
  return text.replace(
    /^([ \t-]*[\w.-]*(?:api[_-]?key|[_-]key|token|secret|passw(?:or)?d|authorization)[ \t]*:)[ \t]*[^\s#].*$/gim,
    '$1 "<redacted>"'
  );
}

export async function runConfigBackup(dir: string, home: string, now: number): Promise<string | null> {
  const members = hermesConfigMembers(home);
  if (members.length === 0) return null;
  const file = `hermes-config-${stamp(now)}.tgz`;
  const out = path.join(dir, file);
  // stage a copy so credentials in config.yaml never reach the archive
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "hp-cfgbak-"));
  try {
    for (const rel of members) {
      const target = path.join(stage, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.cpSync(path.join(home, rel), target, { recursive: true });
      if (rel.endsWith("config.yaml")) fs.writeFileSync(target, redactConfigSecrets(fs.readFileSync(target, "utf8")));
    }
  } catch {
    fs.rmSync(stage, { recursive: true, force: true });
    return null;
  }
  // Archive name relative to `dir` (cwd): GNU tar reads "D:\..." as host "D" and first tries a DNS
  // lookup (~3 s on Windows) before failing; a plain file name works for GNU tar and bsdtar alike.
  const args = ["-czf", file, "-C", stage, ...members];
  const tarOpts = { cwd: dir, timeout: 60_000, maxBuffer: 1024 * 1024 };
  try {
    try {
      await execFileAsync("tar", args, tarOpts);
    } catch (first) {
      if (process.platform !== "win32") throw first;
      await execFileAsync("tar", ["--force-local", ...args], tarOpts);
    }
    fs.chmodSync(out, 0o600);
    const old = fs.readdirSync(dir).filter((f) => /^hermes-config-\d{8}-\d{6}\.tgz$/.test(f)).sort();
    for (const f of old.slice(0, Math.max(0, old.length - KEEP_ARCHIVES))) fs.rmSync(path.join(dir, f), { force: true });
    return file;
  } catch {
    fs.rmSync(out, { force: true });
    return null;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

let inFlightBackup: Promise<BackupStatus> | null = null;

function writeBackupState(dir: string, status: BackupStatus): void {
  const fp = statePath(dir);
  const tmp = `${fp}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(status), { mode: 0o600 });
  fs.renameSync(tmp, fp);
}

export async function runBackup(
  opts: { dir?: string; dataDir?: string; sharedDir?: string; hermesHome?: string; now?: number } = {}
): Promise<BackupStatus> {
  // Prevent concurrent backup runs on the default backup directory from colliding on the same timestamped file
  if (!opts.dir && inFlightBackup) return inFlightBackup;
  const run = runBackupInternal(opts);
  if (!opts.dir) {
    inFlightBackup = run;
    void run.finally(() => {
      if (inFlightBackup === run) inFlightBackup = null;
    });
  }
  return run;
}

async function runBackupInternal(
  opts: { dir?: string; dataDir?: string; sharedDir?: string; hermesHome?: string; now?: number } = {}
): Promise<BackupStatus> {
  const dir = opts.dir ?? backupDir();
  const dataDir = opts.dataDir ?? getPushDataDir();
  const sharedDir = opts.sharedDir ?? getSharedRoot();
  const now = opts.now ?? Date.now();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const roots = [dataDir, sharedDir].filter((p) => fs.existsSync(p));
  const file = `hermes-pocket-data-${stamp(now)}.tgz`;
  const out = path.join(dir, file);
  // Archive name relative to `dir` (cwd), see runConfigBackup: no drive letter for GNU tar to misread.
  const tarOpts = { cwd: dir, timeout: 120_000, maxBuffer: 1024 * 1024 };
  const args = [
    ...(process.platform === "linux" ? ["--ignore-failed-read", "--warning=no-file-changed"] : []),
    "-czf",
    file,
    "--exclude=.papierkorb",
    "--exclude=*.tmp",
    "--exclude=tts-cache",
  ];
  for (const r of roots) args.push("-C", path.dirname(r), path.basename(r));
  try {
    if (roots.length === 0) throw new Error("nothing to back up");
    try {
      await execFileAsync("tar", args, tarOpts);
    } catch (first) {
      // GNU tar returns exit code 1 for non-fatal warnings ("file changed as we read it" or
      // skipped unreadable files under --ignore-failed-read) while still writing a valid archive.
      const exitCode =
        first && typeof first === "object" && "code" in first ? Number((first as { code?: unknown }).code) : NaN;
      if (process.platform === "linux" && exitCode === 1 && fs.existsSync(out) && fs.statSync(out).size > 0) {
        // valid archive written despite non-fatal warning
      } else if (process.platform === "win32") {
        // Last resort for GNU tar if a "-C C:\\..." root is still read as a remote host.
        await execFileAsync("tar", ["--force-local", ...args], tarOpts);
      } else {
        throw first;
      }
    }
    fs.chmodSync(out, 0o600);
    const entries = await verifyArchive(dir, file);
    await runConfigBackup(
      dir,
      opts.hermesHome ?? (process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes")),
      now
    ).catch(() => null);
    const bytes = fs.statSync(out).size;
    for (const old of listArchives(dir).slice(0, Math.max(0, listArchives(dir).length - KEEP_ARCHIVES))) {
      fs.rmSync(path.join(dir, old), { force: true });
    }
    const status: BackupStatus = { at: now, file, bytes, ok: true, count: listArchives(dir).length, entries };
    writeBackupState(dir, status);
    return status;
  } catch (err) {
    fs.rmSync(out, { force: true });
    const stderr =
      err && typeof err === "object" && "stderr" in err && typeof (err as { stderr?: unknown }).stderr === "string"
        ? (err as { stderr: string }).stderr.trim()
        : "";
    const msg = (stderr || (err instanceof Error ? err.message : String(err))).replace(/\s+/g, " ").trim();
    const status: BackupStatus = {
      at: now,
      file: null,
      bytes: null,
      ok: false,
      error: msg.slice(0, 180),
      count: listArchives(dir).length,
    };
    try {
      writeBackupState(dir, status);
    } catch {
      // ignore state write error if disk/permissions fail
    }
    return status;
  }
}

const RETRY_FAILED_MS = 60 * 60 * 1000;

export function startBackupScheduler(): { stop: () => void } {
  if ((process.env.HERMES_POCKET_BACKUP || "").trim().toLowerCase() === "off") return { stop: () => undefined };
  const check = () => {
    const s = getBackupStatus();
    const due = s.at === null || Date.now() - s.at >= (s.ok ? RUN_EVERY_MS : RETRY_FAILED_MS);
    if (due) {
      void runBackup()
        .then((r) => console.log(r.ok ? `[hermes-pocket] data backup ok: ${r.file}` : `[hermes-pocket] data backup failed: ${r.error}`))
        .catch(() => undefined);
    }
  };
  const first = setTimeout(check, 90_000);
  const timer = setInterval(check, 30 * 60_000);
  first.unref();
  timer.unref();
  return {
    stop: () => {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}

/** GET -> status, POST -> run a backup now. */
export async function handlePocketBackupRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig
): Promise<boolean> {
  if (!(await verifyHermesSession(req, config))) {
    sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }
  const method = (req.method || "GET").toUpperCase();
  if (method === "GET") {
    sendJson(res, 200, { ...getBackupStatus() });
    return true;
  }
  if (method !== "POST") {
    sendJson(res, 405, { error: "method_not_allowed" });
    return true;
  }
  if (!isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "forbidden_origin" });
    return true;
  }
  sendJson(res, 200, { ...(await runBackup()) });
  return true;
}
