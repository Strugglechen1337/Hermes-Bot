import { execFile } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ServerConfig } from "./config.js";
import { dbPathForProfile } from "./botActivity.js";
import { verifyHermesSession } from "./push.js";

const execFileAsync = promisify(execFile);
const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const SEP = "\u001f";
const DAYS = 7;

/** What a routine cost and did over the last week. */
export interface RoutineUsage {
  /** runs Hermes started (including the ones a monitor script skipped) */
  runs: number;
  /** skipped by the monitor script: nothing changed, no AI used */
  skipped: number;
  /** ran but had nothing to report ([SILENT] / NO_REPLY) */
  silent: number;
  /** tokens read and written (as the usage sheet counts them; cheap cached reads not included) */
  tokens: number;
  lastAt: number | null;
  /** end reason of the newest run, e.g. "cron_complete", "cron_suppressed", "cron_failed" */
  lastEnd: string;
}

export interface CronSessionRow {
  title: string;
  endReason: string;
  tokens: number;
  startedAt: number;
  lastReply: string;
}

/** Hermes titles a routine's run "<routine name> · Nov 30 14:01": the name without the time stamp. */
export function routineNameFromTitle(title: string): string {
  return title.replace(/\s·\s[^\s·]+\.?\s\d{1,2}(?:,?\s\d{4})?\s\d{1,2}:\d{2}$/, "").trim();
}

export function usageFromRows(rows: CronSessionRow[]): Record<string, RoutineUsage> {
  const out: Record<string, RoutineUsage> = {};
  for (const row of rows) {
    const name = routineNameFromTitle(row.title);
    if (!name) continue;
    const u = (out[name] ??= { runs: 0, skipped: 0, silent: 0, tokens: 0, lastAt: null, lastEnd: "" });
    u.runs += 1;
    u.tokens += row.tokens;
    if (row.endReason === "cron_suppressed") u.skipped += 1;
    else if (/^(\[SILENT\]|NO_REPLY)/i.test(row.lastReply.trim())) u.silent += 1;
    if (u.lastAt === null || row.startedAt > u.lastAt) {
      u.lastAt = row.startedAt;
      u.lastEnd = row.endReason;
    }
  }
  return out;
}

async function readProfileRows(hermesHome: string, profile: string): Promise<CronSessionRow[]> {
  const sql =
    "SELECT COALESCE(s.title,''), COALESCE(s.end_reason,''), " +
    "COALESCE(s.input_tokens,0)+COALESCE(s.output_tokens,0), COALESCE(s.started_at,0), " +
    "replace(COALESCE((SELECT substr(TRIM(m.content),1,12) FROM messages m WHERE m.session_id = s.id AND m.role = 'assistant' " +
    "AND TRIM(COALESCE(m.content,'')) <> '' ORDER BY m.id DESC LIMIT 1),''), char(10), ' ') " +
    `FROM sessions s WHERE s.source = 'cron' AND s.started_at > strftime('%s','now','-${DAYS} days')`;
  try {
    const { stdout } = await execFileAsync(
      "sqlite3",
      ["-readonly", "-cmd", ".timeout 2000", "-separator", SEP, dbPathForProfile(hermesHome, profile), sql],
      {
        timeout: 5000,
        maxBuffer: 4 * 1024 * 1024,
      }
    );
    return (stdout || "")
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [title = "", endReason = "", tokens = "0", startedAt = "0", lastReply = ""] = line.split(SEP);
        return { title, endReason, tokens: Number(tokens) || 0, startedAt: Number(startedAt) || 0, lastReply };
      });
  } catch {
    return [];
  }
}

/** Per bot, per routine name: the last week's runs, skips, silent runs and tokens. */
export async function readRoutineUsage(
  profiles: string[],
  opts: { hermesHome?: string } = {}
): Promise<Record<string, Record<string, RoutineUsage>>> {
  const hermesHome = opts.hermesHome || process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
  const out: Record<string, Record<string, RoutineUsage>> = {};
  await Promise.all(
    profiles
      .filter((p) => SAFE_PROFILE_NAME_RE.test(p))
      .slice(0, 60)
      .map(async (p) => {
        out[p] = usageFromRows(await readProfileRows(hermesHome, p));
      })
  );
  return out;
}

export async function handlePocketRoutineUsageRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL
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
  const profiles = (parsedUrl.searchParams.get("profiles") || "").split(",").map((s) => s.trim()).filter(Boolean);
  send(200, { ok: true, days: DAYS, usage: await readRoutineUsage(profiles) });
  return true;
}
