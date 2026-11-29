import { execFile } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ServerConfig } from "./config.js";
import { dbPathForProfile } from "./botActivity.js";
import { verifyHermesSession } from "./push.js";

const execFileAsync = promisify(execFile);

/**
 * Which stored session is a bot's main chat? Hermes delivers routine results, teammate messages
 * and push notifications into the chat titled exactly "Bot Chat" ("Privater Chat" for private bots).
 * The session list API can order or filter sessions differently, so the app asks the store directly:
 * the newest non-archived conversation with that exact title (one with messages wins over an empty one).
 */
export const BOT_CHAT_TITLES = ["Bot Chat", "Privater Chat"] as const;
const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const SESSION_ID_RE = /^[A-Za-z0-9_.:-]{1,200}$/;

type IdQuery = (dbPath: string, title: string) => Promise<string | null>;

async function queryCanonicalId(dbPath: string, title: string): Promise<string | null> {
  // `title` is one of BOT_CHAT_TITLES (validated by the caller), so it is safe to inline.
  const sql =
    "SELECT s.id FROM sessions s WHERE s.title = '" +
    title +
    "' AND COALESCE(s.archived,0) = 0 AND s.source IN ('local','gui') " +
    "ORDER BY (SELECT COUNT(*) FROM messages m WHERE m.session_id = s.id) > 0 DESC, " +
    "COALESCE((SELECT MAX(m.timestamp) FROM messages m WHERE m.session_id = s.id), s.started_at) DESC LIMIT 1";
  try {
    const { stdout } = await execFileAsync("sqlite3", ["-readonly", dbPath, sql], {
      timeout: 3000,
      maxBuffer: 4096,
    });
    const id = (stdout || "").trim();
    return SESSION_ID_RE.test(id) ? id : null;
  } catch {
    return null;
  }
}

export async function readCanonicalChatId(
  profile: string,
  title: string,
  opts: { hermesHome?: string; query?: IdQuery } = {}
): Promise<string | null> {
  if (!SAFE_PROFILE_NAME_RE.test(profile)) return null;
  if (!(BOT_CHAT_TITLES as readonly string[]).includes(title)) return null;
  const hermesHome = opts.hermesHome || process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
  return (opts.query ?? queryCanonicalId)(dbPathForProfile(hermesHome, profile), title);
}

export async function handlePocketBotChatRoute(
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
  const profile = parsedUrl.searchParams.get("profile") || "";
  const title = parsedUrl.searchParams.get("title") || "Bot Chat";
  send(200, { ok: true, sessionId: await readCanonicalChatId(profile, title) });
  return true;
}
