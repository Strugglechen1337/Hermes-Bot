import { execFile } from "node:child_process";
import { readOwnBrowsers } from "./ownBrowsers.js";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ServerConfig } from "./config.js";
import { discoverHermesProfileDbs } from "./pushWatcher.js";
import { getPushDataDir, verifyHermesSession } from "./push.js";
import { getSharedRoot } from "./sharedFiles.js";
import { getBackupStatus } from "./appBackup.js";
import { readCompatState } from "./hermesCompat.js";

const execFileAsync = promisify(execFile);

export type CheckStatus = "ok" | "warn" | "fail";
export interface CheckResult {
  name: string;
  status: CheckStatus;
  detail: string;
}

type Query = (dbPath: string, sql: string) => Promise<string>;

async function sqliteQuery(dbPath: string, sql: string): Promise<string> {
  const { stdout } = await execFileAsync("sqlite3", ["-readonly", "-cmd", ".timeout 2000", dbPath, sql], {
    timeout: 4000,
    maxBuffer: 64 * 1024,
  });
  return (stdout || "").trim();
}

/** Every bot must have exactly one main chat ("Bot Chat" or, for private bots, "Privater Chat"). */
export async function checkBotChats(
  hermesHome: string,
  query: Query = sqliteQuery
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const target of discoverHermesProfileDbs(hermesHome)) {
    const name = `Chat ${target.displayName}`;
    try {
      const rows = await query(
        target.dbPath,
        "SELECT title || '|' || COUNT(*) FROM sessions WHERE title IN ('Bot Chat','Privater Chat') " +
          "AND COALESCE(archived,0)=0 AND source IN ('local','gui') GROUP BY title"
      );
      const counts: Record<string, number> = {};
      for (const line of rows.split("\n").filter(Boolean)) {
        const [title, n] = line.split("|");
        counts[title] = Number(n);
      }
      const total = (counts["Bot Chat"] || 0) + (counts["Privater Chat"] || 0);
      const dup = Object.entries(counts).filter(([, n]) => n > 1);
      if (total === 0) {
        results.push({ name, status: "warn", detail: "noch kein Hauptchat (wird beim ersten Öffnen angelegt)" });
      } else if (dup.length > 0) {
        results.push({ name, status: "warn", detail: `mehrere Hauptchats mit gleichem Titel (${dup.map(([t, n]) => `${t} ×${n}`).join(", ")})` });
      } else {
        results.push({ name, status: "ok", detail: "Hauptchat vorhanden" });
      }
    } catch {
      results.push({ name, status: "fail", detail: "Datenbank nicht lesbar" });
    }
  }
  if (results.length === 0) results.push({ name: "Bots", status: "warn", detail: "noch keine Bot-Datenbanken (erscheinen mit dem ersten Chat)" });
  return results;
}

async function checkSqliteBinary(): Promise<CheckResult> {
  try {
    await execFileAsync("sqlite3", ["-version"], { timeout: 3000 });
    return { name: "sqlite3", status: "ok", detail: "verfügbar" };
  } catch {
    return { name: "sqlite3", status: "fail", detail: "fehlt – Pushes, Aktivität und Hauptchat-Suche gehen nicht" };
  }
}

function checkWritable(name: string, dir: string): CheckResult {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.selfcheck-${process.pid}`);
    fs.writeFileSync(probe, "ok");
    fs.rmSync(probe, { force: true });
    return { name, status: "ok", detail: "beschreibbar" };
  } catch {
    return { name, status: "fail", detail: "nicht beschreibbar" };
  }
}

async function checkCdp(port: number, label: string): Promise<CheckResult> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) });
    return res.ok
      ? { name: label, status: "ok", detail: "erreichbar" }
      : { name: label, status: "warn", detail: `Antwort ${res.status}` };
  } catch {
    return { name: label, status: "warn", detail: "nicht erreichbar" };
  }
}

export function checkBackupAndCompat(now = Date.now()): CheckResult[] {
  const out: CheckResult[] = [];
  const b = getBackupStatus();
  if (b.at === null) out.push({ name: "Daten-Backup", status: "warn", detail: "noch kein Backup (das erste läuft automatisch)" });
  else if (!b.ok) out.push({ name: "Daten-Backup", status: "fail", detail: `letztes Backup fehlgeschlagen${b.error ? `: ${b.error}` : ""}` });
  else if (now - b.at > 36 * 3_600_000) out.push({ name: "Daten-Backup", status: "warn", detail: "älter als 36 Stunden" });
  else out.push({ name: "Daten-Backup", status: "ok", detail: `${b.count} Stände, zuletzt ${new Date(b.at).toLocaleString("de-DE")}${b.entries ? `, lesbar geprüft (${b.entries} Einträge)` : ""}` });
  const c = readCompatState();
  if (!c) out.push({ name: "Hermes-Schnittstellen", status: "warn", detail: "noch nicht geprüft (läuft automatisch)" });
  else if (!c.ok) out.push({ name: "Hermes-Schnittstellen", status: "warn", detail: c.failures.slice(0, 2).join("; ") });
  else out.push({ name: "Hermes-Schnittstellen", status: "ok", detail: `passen${c.version ? ` zu Hermes v${c.version}` : ""}` });
  return out;
}

function checkDiskAndDbs(hermesHome: string): CheckResult[] {
  const out: CheckResult[] = [];
  try {
    const statfs = (fs as unknown as { statfsSync?: (p: string) => { bsize: number; bavail: number; blocks: number } }).statfsSync;
    if (typeof statfs === "function") {
      const s = statfs(hermesHome);
      const freeGb = (s.bavail * s.bsize) / (1024 ** 3);
      const totalGb = (s.blocks * s.bsize) / (1024 ** 3);
      const usedPct = totalGb > 0 ? Math.round(((totalGb - freeGb) / totalGb) * 100) : 0;
      const status: CheckStatus = freeGb < 5 ? "fail" : freeGb < 15 ? "warn" : "ok";
      out.push({
        name: "Speicherplatz",
        status,
        detail: `${freeGb.toFixed(1)} GB frei (${usedPct} % belegt)`,
      });
    }
  } catch {
    // statfsSync optional on some platforms
  }
  try {
    const targets = discoverHermesProfileDbs(hermesHome);
    let totalBytes = 0;
    let largestName = "";
    let largestBytes = 0;
    for (const t of targets) {
      try {
        const size = fs.statSync(t.dbPath).size;
        totalBytes += size;
        if (size > largestBytes) {
          largestBytes = size;
          largestName = t.displayName;
        }
      } catch {
        // ignore missing db
      }
    }
    if (targets.length > 0) {
      const totalMb = (totalBytes / (1024 * 1024)).toFixed(0);
      const maxMb = (largestBytes / (1024 * 1024)).toFixed(0);
      out.push({
        name: "Bot-Datenbanken",
        status: largestBytes > 512 * 1024 * 1024 ? "warn" : "ok",
        detail: `${targets.length} DBs · ${totalMb} MB gesamt (größte: ${largestName} ${maxMb} MB)`,
      });
    }
  } catch {
    // ignore
  }
  return out;
}

export async function runSelfCheck(
  hermesHome = process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes")
): Promise<{ ok: boolean; checkedAt: number; checks: CheckResult[] }> {
  const checks: CheckResult[] = [
    await checkSqliteBinary(),
    checkWritable("Datenordner", getPushDataDir()),
    checkWritable("Gemeinsamer Ordner", getSharedRoot()),
    ...checkDiskAndDbs(hermesHome),
    await checkCdp(9223, "Einkaufs-Browser"),
    await checkCdp(9224, "Recherche-Browser"),
    ...(await Promise.all(
      Object.entries(readOwnBrowsers()).map(([profile, b]) => checkCdp(b.cdpPort, `Eigener Browser (${profile})`))
    )),
    ...checkBackupAndCompat(),
    ...(await checkBotChats(hermesHome)),
  ];
  return { ok: checks.every((c) => c.status !== "fail"), checkedAt: Date.now(), checks };
}

export async function handlePocketSelfCheckRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig
): Promise<boolean> {
  const send = (status: number, payload: Record<string, unknown>) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(payload));
  };
  if ((req.method || "GET").toUpperCase() !== "GET") {
    send(405, { error: "method_not_allowed" });
    return true;
  }
  if (!(await verifyHermesSession(req, config))) {
    send(401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }
  send(200, { ...(await runSelfCheck()) });
  return true;
}

/** Logs every non-ok check once (used shortly after start so problems show up in the journal). */
export async function logSelfCheckProblems(): Promise<void> {
  try {
    const result = await runSelfCheck();
    const bad = result.checks.filter((c) => c.status !== "ok");
    if (bad.length === 0) {
      console.log(`[hermes-pocket] self-check ok (${result.checks.length} checks)`);
      return;
    }
    for (const c of bad) console.warn(`[hermes-pocket] self-check ${c.status}: ${c.name} – ${c.detail}`);
  } catch (err) {
    console.warn("[hermes-pocket] self-check could not run:", err instanceof Error ? err.message : err);
  }
}
