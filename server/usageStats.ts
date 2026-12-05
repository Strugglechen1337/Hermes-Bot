import { execFile } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ServerConfig } from "./config.js";
import { isBotPrivateOnServer, verifyHermesSession } from "./push.js";
import { discoverHermesProfileDbs } from "./pushWatcher.js";

const execFileAsync = promisify(execFile);

/**
 * How much each bot has worked in the last N days, from the token counters Hermes stores per session
 * (chats, routines and helper agents all count). Private bots are summed into one row without a name.
 * Only totals leave the server, never message content.
 */
export interface UsageRow {
  profile: string;
  label: string;
  sessions: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** of input + output: tokens of routine runs (source cron); the rest is chats and helpers */
  routineTokens?: number;
  private?: boolean;
}

interface RawUsage {
  sessions: number;
  inp: number;
  out: number;
  cost: number;
  cron?: number;
}

async function queryUsage(dbPath: string, sinceSeconds: number): Promise<RawUsage | null> {
  const sql =
    "SELECT COUNT(*) AS sessions, COALESCE(SUM(input_tokens),0) AS inp, COALESCE(SUM(output_tokens),0) AS out, " +
    "COALESCE(SUM(COALESCE(actual_cost_usd, estimated_cost_usd, 0)),0) AS cost, " +
    "COALESCE(SUM(CASE WHEN source = 'cron' THEN COALESCE(input_tokens,0) + COALESCE(output_tokens,0) ELSE 0 END),0) AS cron FROM sessions " +
    `WHERE started_at >= ${Math.floor(sinceSeconds)}`;
  try {
    const { stdout } = await execFileAsync(
      "sqlite3",
      ["-readonly", "-cmd", ".timeout 2000", "-json", dbPath, sql],
      { timeout: 5000, maxBuffer: 16 * 1024 }
    );
    const rows = JSON.parse((stdout || "").trim() || "[]") as Partial<RawUsage>[];
    const r = rows[0];
    if (!r) return null;
    return { sessions: Number(r.sessions) || 0, inp: Number(r.inp) || 0, out: Number(r.out) || 0, cost: Number(r.cost) || 0, cron: Number(r.cron) || 0 };
  } catch {
    return null;
  }
}

export async function readUsage(
  days: number,
  opts: {
    hermesHome?: string;
    nowMs?: number;
    isPrivate?: (name: string) => boolean;
    query?: (dbPath: string, sinceSeconds: number) => Promise<RawUsage | null>;
  } = {}
): Promise<UsageRow[]> {
  const home = opts.hermesHome || process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
  const since = ((opts.nowMs ?? Date.now()) - days * 86_400_000) / 1000;
  const query = opts.query ?? queryUsage;
  const isPrivate = opts.isPrivate ?? ((n: string) => n !== "default" && isBotPrivateOnServer(n));
  const rows: UsageRow[] = [];
  const priv: UsageRow = { profile: "", label: "Private Bots", sessions: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, private: true };
  let privSeen = false;
  const targets = discoverHermesProfileDbs(home);
  const queried = await Promise.all(
    targets.map(async (t) => ({ t, raw: await query(t.dbPath, since) }))
  );
  for (const { t, raw } of queried) {
    if (!raw) continue;
    if (isPrivate(t.profileName)) {
      privSeen = true;
      priv.sessions += raw.sessions;
      priv.inputTokens += raw.inp;
      priv.outputTokens += raw.out;
      priv.costUsd += raw.cost;
      priv.routineTokens = (priv.routineTokens ?? 0) + (raw.cron ?? 0);
    } else {
      rows.push({
        profile: t.profileName,
        label: t.displayName,
        sessions: raw.sessions,
        inputTokens: raw.inp,
        outputTokens: raw.out,
        costUsd: Math.round(raw.cost * 100) / 100,
        routineTokens: raw.cron ?? 0,
      });
    }
  }
  rows.sort((a, b) => b.inputTokens + b.outputTokens - (a.inputTokens + a.outputTokens));
  if (privSeen) rows.push({ ...priv, costUsd: Math.round(priv.costUsd * 100) / 100 });
  return rows;
}

export async function handlePocketUsageRoute(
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
  const requested = Number(parsedUrl.searchParams.get("days"));
  const days = requested === 1 || requested === 30 ? requested : 7;
  send(200, { ok: true, days, rows: await readUsage(days) });
  return true;
}
