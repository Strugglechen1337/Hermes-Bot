import { execFile } from "node:child_process";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { isCancelledStatus, isDeliveredStatus } from "../shared/packages.js";
import type { ServerConfig } from "./config.js";
import { dispatchPushNotification, getPushBlockReason, getPushDataDir, isBotPrivateOnServer, verifyHermesSession } from "./push.js";
import { discoverHermesProfileDbs } from "./pushWatcher.js";
import { previewLine } from "./botChat.js";
import { routineNameFromTitle } from "./routineUsage.js";

const execFileAsync = promisify(execFile);
const SEP = "\u001f";

function hermesHomeDir(): string {
  return process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
}

/** Bots whose data may be shown: everything but private bots. */
function publicTargets(home: string) {
  return discoverHermesProfileDbs(home).filter((t) => t.profileName === "default" || !isBotPrivateOnServer(t.profileName));
}

async function sqliteRows(dbPath: string, sql: string, maxBuffer = 2 * 1024 * 1024): Promise<string[][]> {
  try {
    const { stdout } = await execFileAsync(
      "sqlite3",
      ["-readonly", "-cmd", ".timeout 2000", "-separator", SEP, dbPath, sql],
      { timeout: 5000, maxBuffer }
    );
    return (stdout || "")
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => l.split(SEP));
  } catch {
    return [];
  }
}

// ───────────────────────── Packages ─────────────────────────

export interface PackageEntry {
  bot: string;
  botLabel: string;
  shop: string;
  product: string;
  status: string;
  arrival: string | null;
  carrier: string | null;
  orderNumber: string | null;
  trackingNumber: string | null;
  delivered: boolean;
}

const PLACEHOLDER_RE = /^(?:-+|–|—|\?+|n\/?a|k\.?\s?a|keine angabe|(?:noch\s+)?(?:unbekannt|nicht bekannt|offen|ausstehend)|unknown|tbd)$/i;
const clean = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
  return s && !PLACEHOLDER_RE.test(s.replace(/[.…]+$/, "")) ? s : null;
};

/**
 * Shipments a bot keeps in `state/packages.json` ({ shipments: [...] }), as the package overview shows them:
 * everything still on its way, and delivered ones for three more days after arrival. Cancelled ones are left out.
 */
export function packagesFromFile(json: unknown, bot: string, botLabel: string, now = new Date()): PackageEntry[] {
  const list = json && typeof json === "object" ? (json as { shipments?: unknown }).shipments : null;
  if (!Array.isArray(list)) return [];
  const cutoff = new Date(now.getTime() - 3 * 86_400_000).toISOString().slice(0, 10);
  const out: PackageEntry[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const s = raw as Record<string, unknown>;
    const product = clean(s.product);
    const status = clean(s.status) || "Unbekannter Status";
    if (!product || isCancelledStatus(status)) continue;
    const delivered = isDeliveredStatus(status);
    const arrival = clean(s.arrival);
    if (delivered && (!arrival || arrival.slice(0, 10) < cutoff)) continue;
    out.push({
      bot,
      botLabel,
      shop: clean(s.shop) || "Shop",
      product,
      status,
      arrival,
      carrier: clean(s.carrier),
      orderNumber: clean(s.order_number),
      trackingNumber: clean(s.tracking_number),
      delivered,
    });
  }
  return out;
}

export function readPackages(home = hermesHomeDir()): { packages: PackageEntry[]; updatedAt: number | null } {
  const packages: PackageEntry[] = [];
  let updatedAt: number | null = null;
  for (const t of publicTargets(home)) {
    const file = path.join(path.dirname(t.dbPath), "state", "packages.json");
    try {
      const stat = fs.statSync(file);
      const json = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
      packages.push(...packagesFromFile(json, t.profileName, t.displayName));
      updatedAt = Math.max(updatedAt ?? 0, stat.mtimeMs);
    } catch {
      // no package list for this bot
    }
  }
  // on their way first (soonest arrival first), delivered last
  packages.sort((a, b) => Number(a.delivered) - Number(b.delivered) || (a.arrival || "9999").localeCompare(b.arrival || "9999"));
  return { packages, updatedAt };
}

// ───────────────────────── Today's routine runs ─────────────────────────

export type RunOutcome = "reported" | "silent" | "skipped" | "failed";

export interface TodayRun {
  bot: string;
  botLabel: string;
  routine: string;
  at: number;
  outcome: RunOutcome;
  tokens: number;
  /** what it reported, one line (reported runs only) */
  preview: string;
}

export function runOutcome(endReason: string, lastReply: string): RunOutcome {
  if (endReason === "cron_suppressed") return "skipped";
  if (/fail|error|crash|timeout|abort/i.test(endReason)) return "failed";
  if (!lastReply.trim() || /^(\[SILENT\]|NO_REPLY)/i.test(lastReply.trim())) return "silent";
  return "reported";
}

const CRON_RUN_SQL = (since: number) =>
  "SELECT s.id, COALESCE(s.title,''), COALESCE(s.end_reason,''), COALESCE(s.input_tokens,0)+COALESCE(s.output_tokens,0), " +
  "COALESCE(s.started_at,0), replace(replace(COALESCE((SELECT substr(TRIM(m.content),1,400) FROM messages m WHERE m.session_id = s.id " +
  "AND m.role = 'assistant' AND TRIM(COALESCE(m.content,'')) <> '' ORDER BY m.id DESC LIMIT 1),''), char(10), ' '), char(31), ' ') " +
  `FROM sessions s WHERE s.source = 'cron' AND s.started_at >= ${Math.floor(since)} ORDER BY s.started_at`;

interface CronRunRow {
  id: string;
  title: string;
  endReason: string;
  tokens: number;
  startedAt: number;
  lastReply: string;
}

async function readCronRuns(dbPath: string, since: number): Promise<CronRunRow[]> {
  return (await sqliteRows(dbPath, CRON_RUN_SQL(since))).map(([id = "", title = "", endReason = "", tokens = "0", startedAt = "0", lastReply = ""]) => ({
    id,
    title,
    endReason,
    tokens: Number(tokens) || 0,
    startedAt: Number(startedAt) || 0,
    lastReply,
  }));
}

function startOfLocalDay(now = new Date()): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime() / 1000;
}

export async function readToday(home = hermesHomeDir(), now = new Date()): Promise<{ runs: TodayRun[]; chatMessages: Record<string, number> }> {
  const since = startOfLocalDay(now);
  const runs: TodayRun[] = [];
  const chatMessages: Record<string, number> = {};
  await Promise.all(
    publicTargets(home).map(async (t) => {
      const [cronRuns, countRows] = await Promise.all([
        readCronRuns(t.dbPath, since),
        sqliteRows(
          t.dbPath,
          // only what the user wrote: routine results, teammate messages and app notes also arrive as user turns
          `SELECT COUNT(*) FROM messages m JOIN sessions s ON s.id = m.session_id WHERE m.role = 'user' AND s.source IN ('local','gui') ` +
            `AND m.timestamp >= ${Math.floor(since)} AND TRIM(COALESCE(m.content,'')) <> '' AND substr(TRIM(m.content),1,1) <> '[' ` +
            `AND m.content NOT LIKE 'Message from %' AND m.content NOT LIKE 'Cronjob Response:%'`
        ),
      ]);
      for (const r of cronRuns) {
        const outcome = runOutcome(r.endReason, r.lastReply);
        runs.push({
          bot: t.profileName,
          botLabel: t.displayName,
          routine: routineNameFromTitle(r.title) || "Routine",
          at: r.startedAt,
          outcome,
          tokens: r.tokens,
          preview: outcome === "reported" ? previewLine("assistant", r.lastReply) : "",
        });
      }
      const [[count = "0"] = []] = countRows;
      if (Number(count) > 0) chatMessages[t.profileName] = Number(count);
    })
  );
  runs.sort((a, b) => b.at - a.at);
  return { runs, chatMessages };
}

// ───────────────────────── Routine watcher ─────────────────────────

/** Words in a routine's own answer that mean something went wrong although the run "completed". */
const PROBLEM_RE =
  /(nicht vorhanden|fehlgeschlagen|command not found|no such file|permission denied|traceback|konnte nicht (?:gesendet|versendet|ausgeführt|gelesen|abgerufen|erreicht|geladen|gespeichert)|zugriff verweigert|authentication failed|anmeldung fehlgeschlagen|\babgebrochen\b|\bgestoppt\b)/i;

export interface WatchFinding {
  sessionId: string;
  bot: string;
  routine: string;
  kind: "failed" | "problem" | "expensive";
  detail: string;
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Which of the new runs deserve a heads-up: failed ones, completed ones whose answer names a problem, and
 * ones that used far more than usual (over 3× the routine's median of the last runs, and over 300k tokens).
 * `history` holds earlier runs of the same bot for the median.
 */
export function findProblems(bot: string, fresh: CronRunRow[], history: CronRunRow[]): WatchFinding[] {
  const out: WatchFinding[] = [];
  for (const r of fresh) {
    const routine = routineNameFromTitle(r.title) || "Routine";
    if (runOutcome(r.endReason, r.lastReply) === "failed") {
      out.push({ sessionId: r.id, bot, routine, kind: "failed", detail: "Lauf fehlgeschlagen" });
      continue;
    }
    const problem = r.lastReply.match(PROBLEM_RE);
    if (problem) {
      const at = Math.max(0, (problem.index ?? 0) - 60);
      out.push({ sessionId: r.id, bot, routine, kind: "problem", detail: previewLine("assistant", r.lastReply.slice(at, at + 160)) });
      continue;
    }
    const usual = median(history.filter((h) => routineNameFromTitle(h.title) === routine && h.id !== r.id && h.tokens > 0).map((h) => h.tokens));
    if (usual > 0 && r.tokens > 3 * usual && r.tokens > 300_000) {
      out.push({
        sessionId: r.id,
        bot,
        routine,
        kind: "expensive",
        detail: `${Math.round(r.tokens / 1000)} Tsd. Token statt sonst etwa ${Math.round(usual / 1000)} Tsd.`,
      });
    }
  }
  return out;
}

interface WatcherState {
  lastScan: number;
  notified: string[];
}

function watcherStatePath(): string {
  return path.join(getPushDataDir(), "routine-watcher.json");
}

function loadWatcherState(): WatcherState | null {
  try {
    const s = JSON.parse(fs.readFileSync(watcherStatePath(), "utf8")) as WatcherState;
    return typeof s.lastScan === "number" && Array.isArray(s.notified) ? s : null;
  } catch {
    return null;
  }
}

function saveWatcherState(state: WatcherState): void {
  try {
    fs.mkdirSync(path.dirname(watcherStatePath()), { recursive: true, mode: 0o700 });
    fs.writeFileSync(watcherStatePath(), JSON.stringify(state), { mode: 0o600 });
  } catch {
    // next scan tries again
  }
}

const KIND_TITLE: Record<WatchFinding["kind"], string> = {
  failed: "Routine fehlgeschlagen",
  problem: "Routine meldet ein Problem",
  expensive: "Routine ungewöhnlich teuer",
};

async function scanOnce(home: string): Promise<void> {
  const nowS = Date.now() / 1000;
  const state = loadWatcherState();
  if (!state) {
    // first start: nothing from the past is reported
    saveWatcherState({ lastScan: nowS, notified: [] });
    return;
  }
  const notified = new Set(state.notified);
  let sentThisScan = 0;
  for (const t of publicTargets(home)) {
    const recent = await readCronRuns(t.dbPath, nowS - 14 * 86_400);
    // runs that started after the last scan minus a margin (a run may still have been going then)
    const fresh = recent.filter((r) => r.startedAt >= state.lastScan - 1800 && r.endReason && !notified.has(r.id));
    for (const f of findProblems(t.profileName, fresh, recent)) {
      notified.add(f.sessionId);
      if (sentThisScan >= 3 || getPushBlockReason(f.bot)) continue;
      sentThisScan += 1;
      await dispatchPushNotification({
        title: KIND_TITLE[f.kind],
        body: `${f.routine}: ${f.detail}`,
        bot: f.bot,
        tag: `routine-watch-${f.sessionId}`,
        url: "/?tab=routines",
      }).catch(() => null);
    }
  }
  saveWatcherState({ lastScan: nowS, notified: [...notified].slice(-300) });
}

/** Every 10 minutes: tell the user (push) when a routine failed, reported a problem or cost far more than usual. */
export function startRoutineWatcher(intervalMs = 10 * 60_000): { stop: () => void } {
  const home = hermesHomeDir();
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    void scanOnce(home)
      .catch((err) => console.error("[hermes-pocket] Routine watcher:", err instanceof Error ? err.message : err))
      .finally(() => {
        running = false;
      });
  };
  const first = setTimeout(tick, 60_000);
  const timer = setInterval(tick, intervalMs);
  first.unref?.();
  timer.unref?.();
  return {
    stop: () => {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}

// ───────────────────────── Routes ─────────────────────────

export async function handlePocketInsightsRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  pathname: string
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
  if (pathname === "/api/pocket/packages") {
    send(200, { ok: true, ...readPackages() });
    return true;
  }
  if (pathname === "/api/pocket/today") {
    send(200, { ok: true, ...(await readToday()) });
    return true;
  }
  return false;
}
