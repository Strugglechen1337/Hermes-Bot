import { execFile } from "node:child_process";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ServerConfig } from "./config.js";
import { verifyHermesSession } from "./push.js";

const execFileAsync = promisify(execFile);

/**
 * "Is this bot working right now?" for the hand-off indicator in the chat.
 * A bot counts as working when its newest stored message is younger than `WORKING_WINDOW_S`
 * (Hermes writes a row for every user turn, tool call and tool result). Only a yes/no and a
 * timestamp leave the server, never message content. Private bots are never reported.
 */
export const WORKING_WINDOW_S = 45;
const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

/** Who the current work is for: the user, another bot (a teammate asked), or a routine. */
export type WorkKind = "user" | "bot" | "routine";

export interface BotActivity {
  working: boolean;
  lastMs: number | null;
  kind?: WorkKind;
  /** Handle of the bot that asked (only for kind "bot"). */
  from?: string;
  /** Name of the routine that is running (only for kind "routine"). */
  routine?: string;
}

export interface NewestRow {
  seconds: number;
  source: string;
  lastUser: string;
  /** Title of the newest session (routine runs are titled "<name> · Nov 29 08:00"). */
  title?: string;
  /** Newest stored row: who wrote it and why the model stopped ("stop" = final answer, "tool_calls" = still working). */
  role?: string;
  finishReason?: string;
}

/**
 * A bot is working while its newest row is recent, unless that row is its finished answer
 * (assistant + finish_reason "stop"). A pending tool step may legitimately be silent for a while.
 */
export function isWorking(row: NewestRow, ageMs: number): boolean {
  if (row.role === "assistant" && row.finishReason && row.finishReason !== "tool_calls") return false;
  if (row.role === "tool" || row.finishReason === "tool_calls") return ageMs < 180_000;
  if (row.role === "user") return ageMs < 120_000;
  return ageMs < WORKING_WINDOW_S * 1000;
}

type NewestQuery = (dbPath: string) => Promise<NewestRow | null>;

const BOT_DM_RE = /^Message from\s+(?:\S+\s+)?[^(\n:]{0,80}\(@([a-zA-Z0-9_-]{1,64})\)\s*:/;

/** "Mika: Wichtige Mails melden · Nov 29 08:00" -> "Mika: Wichtige Mails melden". */
export function routineNameFrom(title: string | undefined, lastUser: string): string | undefined {
  const fromTitle = (title || "")
    .replace(/\s*[·•]\s*[A-Za-zÄÖÜäöü]{3,}\.?\s+\d{1,2}(?:\s+\d{4})?\s+\d{1,2}:\d{2}\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (fromTitle) return fromTitle.slice(0, 80);
  const m = (lastUser || "").match(/^Cronjob Response:\s*([^\n(]{2,80})/i) || (lastUser || "").match(/^\[Cronjob\s+"([^"]{2,80})"/i);
  return m ? m[1].trim() : undefined;
}

/** Classifies the newest turn: routine, asked by a teammate bot, or for the user. */
export function classifyWork(
  source: string,
  lastUser: string,
  title?: string
): { kind: WorkKind; from?: string; routine?: string } {
  const text = (lastUser || "").trim();
  if (
    source === "cron" ||
    /^\[IMPORTANT:\s*You are running as a scheduled cron job/i.test(text) ||
    /^(?:Cronjob Response:|\[Cronjob\s+")/i.test(text)
  ) {
    const routine = routineNameFrom(source === "cron" ? title : undefined, text);
    return { kind: "routine", ...(routine ? { routine } : {}) };
  }
  const dm = text.match(BOT_DM_RE);
  if (dm) return { kind: "bot", from: dm[1] };
  return { kind: "user" };
}

const newestRowCache = new Map<string, { mtimeMs: number; size: number; row: NewestRow | null }>();

function dbStamp(dbPath: string): { mtimeMs: number; size: number } | null {
  try {
    let mtimeMs = 0;
    let size = 0;
    const base = fs.statSync(dbPath);
    mtimeMs = Math.max(mtimeMs, base.mtimeMs);
    size += base.size;
    for (const suffix of ["-wal", "-shm"]) {
      try {
        const st = fs.statSync(`${dbPath}${suffix}`);
        mtimeMs = Math.max(mtimeMs, st.mtimeMs);
        size += st.size;
      } catch {
        // optional WAL/SHM
      }
    }
    return { mtimeMs, size };
  } catch {
    return null;
  }
}

async function newestMessage(dbPath: string): Promise<NewestRow | null> {
  const stamp = dbStamp(dbPath);
  if (stamp) {
    const cached = newestRowCache.get(dbPath);
    if (cached && cached.mtimeMs === stamp.mtimeMs && cached.size === stamp.size) {
      return cached.row;
    }
  }
  const sql =
    "SELECT m.timestamp AS ts, m.role AS role, m.finish_reason AS fr, s.source AS source, s.title AS title, " +
    "(SELECT substr(u.content,1,240) FROM messages u WHERE u.session_id = m.session_id AND u.role = 'user' ORDER BY u.id DESC LIMIT 1) AS lastUser " +
    "FROM messages m JOIN sessions s ON s.id = m.session_id WHERE COALESCE(s.source, '') <> 'oneshot' ORDER BY m.id DESC LIMIT 1";
  try {
    const { stdout } = await execFileAsync("sqlite3", ["-readonly", "-cmd", ".timeout 2000", "-json", dbPath, sql], {
      timeout: 3000,
      maxBuffer: 16 * 1024,
    });
    const rows = JSON.parse((stdout || "").trim() || "[]") as {
      ts?: number;
      role?: string;
      fr?: string;
      source?: string;
      title?: string;
      lastUser?: string;
    }[];
    const row = rows[0];
    const parsed: NewestRow | null =
      !row || typeof row.ts !== "number"
        ? null
        : {
            seconds: row.ts,
            source: String(row.source || ""),
            lastUser: String(row.lastUser || ""),
            title: row.title || undefined,
            role: row.role || undefined,
            finishReason: row.fr || undefined,
          };
    if (stamp) {
      if (newestRowCache.size > 100) newestRowCache.clear();
      newestRowCache.set(dbPath, { mtimeMs: stamp.mtimeMs, size: stamp.size, row: parsed });
    }
    return parsed;
  } catch {
    return null;
  }
}

export function dbPathForProfile(hermesHome: string, profile: string): string {
  return profile === "default"
    ? path.join(hermesHome, "state.db")
    : path.join(hermesHome, "profiles", profile, "state.db");
}

export async function readBotActivity(
  profiles: string[],
  opts: {
    hermesHome?: string;
    nowMs?: number;
    isPrivate?: (name: string) => boolean;
    query?: NewestQuery;
  } = {}
): Promise<Record<string, BotActivity>> {
  const hermesHome = opts.hermesHome || process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
  const now = opts.nowMs ?? Date.now();
  const query = opts.query ?? newestMessage;
  const result: Record<string, BotActivity> = {};
  const names = Array.from(new Set(profiles)).filter((p) => SAFE_PROFILE_NAME_RE.test(p)).slice(0, 20);
  await Promise.all(
    names.map(async (name) => {
      if (opts.isPrivate?.(name)) return;
      const row = await query(dbPathForProfile(hermesHome, name));
      const lastMs = row === null ? null : Math.round(row.seconds * 1000);
      const working = lastMs !== null && row !== null && isWorking(row, now - lastMs);
      result[name] = {
        working,
        lastMs,
        ...(working && row ? classifyWork(row.source, row.lastUser, row.title) : {}),
      };
    })
  );
  return result;
}

export async function handlePocketBotActivityRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL,
  isPrivate: (name: string) => boolean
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
  const bots = (parsedUrl.searchParams.get("bots") || "").split(",").map((s) => s.trim()).filter(Boolean);
  send(200, { ok: true, bots: await readBotActivity(bots, { isPrivate }) });
  return true;
}
