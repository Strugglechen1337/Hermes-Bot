import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import type { ServerConfig } from "./config.js";
import { getPushDataDir, verifyHermesSession } from "./push.js";
import { isSameOriginRequest } from "./security.js";

/**
 * What a bot remembers: Hermes keeps two plain files per profile in `<profile>/memories/`:
 * `MEMORY.md` (the bot's own notes) and `USER.md` (what it knows about the user). Entries are separated by a
 * line holding only `§`. The app lists them and can remove single entries or empty a file; before every change
 * the file is copied into the app's data folder, so nothing is lost for good by one tap. Adding is left to the
 * bot itself (it writes through its own memory tool).
 */

export const ENTRY_DELIMITER = "\n§\n";
export type MemoryTarget = "memory" | "user";
const FILES: Record<MemoryTarget, string> = { memory: "MEMORY.md", user: "USER.md" };
const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

export function parseMemory(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split(ENTRY_DELIMITER)
    .map((e) => e.trim())
    .filter(Boolean);
}

export function serializeMemory(entries: string[]): string {
  return entries.join(ENTRY_DELIMITER);
}

function hermesHome(): string {
  return process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
}

export function memoryDir(profile: string, home = hermesHome()): string | null {
  if (profile === "default") return path.join(home, "memories");
  if (!SAFE_PROFILE_NAME_RE.test(profile)) return null;
  const dir = path.join(home, "profiles", profile);
  return fs.existsSync(dir) ? path.join(dir, "memories") : null;
}

export function readMemory(profile: string, home = hermesHome()): Record<MemoryTarget, string[]> | null {
  const dir = memoryDir(profile, home);
  if (!dir) return null;
  const read = (t: MemoryTarget) => {
    try {
      return parseMemory(fs.readFileSync(path.join(dir, FILES[t]), "utf8"));
    } catch {
      return [];
    }
  };
  return { memory: read("memory"), user: read("user") };
}

export type MemoryChange = { action: "remove"; text: string } | { action: "clear" };

/** Applies one change. Returns false when the entry is gone already or the bot does not exist. */
export function changeMemory(
  profile: string,
  target: MemoryTarget,
  change: MemoryChange,
  opts: { home?: string; backupDir?: string; now?: number } = {}
): boolean {
  const dir = memoryDir(profile, opts.home);
  if (!dir) return false;
  const file = path.join(dir, FILES[target]);
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return false;
  }
  const entries = parseMemory(raw);
  let next: string[];
  if (change.action === "clear") {
    next = [];
  } else {
    const i = entries.findIndex((e) => e === change.text.trim());
    if (i < 0) return false;
    next = entries.filter((_, idx) => idx !== i);
  }
  const backups = opts.backupDir ?? path.join(getPushDataDir(), "memory-backups");
  fs.mkdirSync(backups, { recursive: true, mode: 0o700 });
  const stamp = new Date(opts.now ?? Date.now()).toISOString().replace(/[-:T]/g, "").slice(0, 14);
  fs.writeFileSync(path.join(backups, `${profile}-${FILES[target]}-${stamp}`), raw, { mode: 0o600 });
  const tmp = `${file}.pocket-tmp`;
  fs.writeFileSync(tmp, serializeMemory(next), { mode: 0o600 });
  fs.renameSync(tmp, file);
  // keep the newest 30 backups per profile and file
  const prefix = `${profile}-${FILES[target]}-`;
  const old = fs.readdirSync(backups).filter((f) => f.startsWith(prefix)).sort();
  for (const f of old.slice(0, Math.max(0, old.length - 30))) fs.rmSync(path.join(backups, f), { force: true });
  return true;
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 16 * 1024) return {};
    chunks.push(buf);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** GET ?profile= -> { memory: [...], user: [...] }; POST { profile, target, action: "remove"|"clear", text? } */
export async function handlePocketMemoryRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL
): Promise<boolean> {
  if (!(await verifyHermesSession(req, config))) {
    sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }
  const method = (req.method || "GET").toUpperCase();
  if (method === "GET") {
    const data = readMemory((parsedUrl.searchParams.get("profile") || "").trim());
    if (!data) {
      sendJson(res, 404, { error: "not_found" });
      return true;
    }
    sendJson(res, 200, { ok: true, ...data });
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
  const body = await readJsonBody(req);
  const profile = typeof body.profile === "string" ? body.profile.trim() : "";
  const target = body.target === "memory" || body.target === "user" ? body.target : null;
  const change: MemoryChange | null =
    body.action === "clear"
      ? { action: "clear" }
      : body.action === "remove" && typeof body.text === "string" && body.text.trim()
        ? { action: "remove", text: body.text }
        : null;
  if (!profile || !target || !change) {
    sendJson(res, 400, { error: "bad_request" });
    return true;
  }
  if (!changeMemory(profile, target, change)) {
    sendJson(res, 404, { error: "not_found", detail: "Eintrag nicht mehr vorhanden." });
    return true;
  }
  sendJson(res, 200, { ok: true, ...(readMemory(profile) ?? { memory: [], user: [] }) });
  return true;
}
