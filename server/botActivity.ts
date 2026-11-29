import { execFile } from "node:child_process";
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

export interface BotActivity {
  working: boolean;
  lastMs: number | null;
}

type NewestQuery = (dbPath: string) => Promise<number | null>;

async function newestMessageSeconds(dbPath: string): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      "sqlite3",
      ["-readonly", dbPath, "select max(timestamp) from messages"],
      { timeout: 3000, maxBuffer: 4096 }
    );
    const value = Number.parseFloat((stdout || "").trim());
    return Number.isFinite(value) ? value : null;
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
  const query = opts.query ?? newestMessageSeconds;
  const result: Record<string, BotActivity> = {};
  const names = Array.from(new Set(profiles)).filter((p) => SAFE_PROFILE_NAME_RE.test(p)).slice(0, 20);
  await Promise.all(
    names.map(async (name) => {
      if (opts.isPrivate?.(name)) return;
      const seconds = await query(dbPathForProfile(hermesHome, name));
      const lastMs = seconds === null ? null : Math.round(seconds * 1000);
      result[name] = { working: lastMs !== null && now - lastMs < WORKING_WINDOW_S * 1000, lastMs };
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
