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
 * Which stored session is a bot's main chat? The conversation the user used last: the newest non-archived
 * chat (source local/gui) by its latest message, counting the chat titled exactly "Bot Chat" ("Privater Chat"
 * for private bots, where Hermes delivers routine results and teammate messages) and every chat the user
 * actually wrote in. A new chat gets an automatic title right after the first answer and loses the
 * canonical name, so going by the title alone brought the old chat back after the phone was locked.
 * The session list API can order or filter sessions differently, so the app asks the store directly.
 */
export const BOT_CHAT_TITLES = ["Bot Chat", "Privater Chat"] as const;
const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const SESSION_ID_RE = /^[A-Za-z0-9_.:-]{1,200}$/;

type IdQuery = (dbPath: string, title: string) => Promise<string | null>;

async function queryCanonicalId(dbPath: string, title: string): Promise<string | null> {
  // `title` is one of BOT_CHAT_TITLES (validated by the caller), so it is safe to inline.
  const sql =
    "SELECT s.id FROM sessions s WHERE COALESCE(s.archived,0) = 0 AND s.source IN ('local','gui') " +
    "AND (s.title = '" +
    title +
    "' OR (EXISTS (SELECT 1 FROM messages u WHERE u.session_id = s.id AND u.role = 'user') " +
    "AND COALESCE((SELECT substr(f.content,1,13) FROM messages f WHERE f.session_id = s.id AND f.role = 'user' ORDER BY f.id LIMIT 1),'') <> 'Message from ')) " +
    "ORDER BY COALESCE((SELECT MAX(m.timestamp) FROM messages m WHERE m.session_id = s.id), s.started_at) DESC LIMIT 1";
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

export interface CanonicalChatInfo {
  title: string;
  lastActive: number;
  messageCount: number;
  /** The newest bot answer or user message, shortened ("Du: …" for the user's own). */
  preview: string;
}

/** One line for the bot list: tags, markdown and a routine's header removed. */
export function previewLine(role: string, content: string): string {
  const text = (content || "")
    .replace(/^Cronjob Response:[\s\S]*?-{3,}\s*/i, "")
    .replace(/\[(?:REACT|CHOICE_CARD|POCKET_PAGE|PACKAGE_CARD|DEAL_CARD|SILENT)[^\]]*\]/gi, " ")
    .replace(/MEDIA:\s*\S+/g, " 📎 ")
    .replace(/[*_`#>]+/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
  if (!text) return "";
  return role === "user" ? `Du: ${text}` : text;
}

/** Title, time of the newest message and message count of one session (the list API's own last_active can be stale). */
async function queryChatInfo(dbPath: string, sessionId: string): Promise<CanonicalChatInfo | null> {
  if (!SESSION_ID_RE.test(sessionId)) return null;
  const sql =
    "SELECT COALESCE(s.title,''), COALESCE((SELECT MAX(m.timestamp) FROM messages m WHERE m.session_id = s.id), s.started_at, 0), " +
    // all rows, like the session list's message_count the read cursors were built from
    "(SELECT COUNT(*) FROM messages m WHERE m.session_id = s.id), " +
    "COALESCE((SELECT p.role FROM messages p WHERE p.session_id = s.id AND p.role IN ('user','assistant') AND TRIM(COALESCE(p.content,'')) <> '' ORDER BY p.id DESC LIMIT 1),''), " +
    "replace(replace(COALESCE((SELECT substr(p.content,1,600) FROM messages p WHERE p.session_id = s.id AND p.role IN ('user','assistant') AND TRIM(COALESCE(p.content,'')) <> '' ORDER BY p.id DESC LIMIT 1),''), char(10), ' '), char(31), ' ') " +
    "FROM sessions s WHERE s.id = '" +
    sessionId +
    "' LIMIT 1";
  try {
    const { stdout } = await execFileAsync("sqlite3", ["-readonly", "-separator", "\u001f", dbPath, sql], {
      timeout: 3000,
      maxBuffer: 65536,
    });
    const [title = "", last = "0", count = "0", role = "", content = ""] = (stdout || "").replace(/\r?\n$/, "").split("\u001f");
    if (!title && last === "0") return null;
    return { title, lastActive: Number(last) || 0, messageCount: Number(count) || 0, preview: previewLine(role, content) };
  } catch {
    return null;
  }
}

export async function readCanonicalChatInfo(
  profile: string,
  sessionId: string,
  opts: { hermesHome?: string } = {}
): Promise<CanonicalChatInfo | null> {
  if (!SAFE_PROFILE_NAME_RE.test(profile)) return null;
  const hermesHome = opts.hermesHome || process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
  return queryChatInfo(dbPathForProfile(hermesHome, profile), sessionId);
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
  // `session=<id>`: only the stamp of that one chat (newest message time and count), so an open chat can ask
  // cheaply whether anything changed instead of downloading its whole history every few seconds.
  const stampFor = parsedUrl.searchParams.get("session") || "";
  if (stampFor) {
    const info = SESSION_ID_RE.test(stampFor) ? await readCanonicalChatInfo(profile, stampFor) : null;
    send(200, { ok: true, sessionId: info ? stampFor : null, ...(info ? { info: { lastActive: info.lastActive, messageCount: info.messageCount } } : {}) });
    return true;
  }
  const title = parsedUrl.searchParams.get("title") || "Bot Chat";
  const sessionId = await readCanonicalChatId(profile, title);
  // `info=1`: also title, newest message time and count, for the bot list and the unread check
  const info = sessionId && parsedUrl.searchParams.get("info") === "1" ? await readCanonicalChatInfo(profile, sessionId) : null;
  send(200, { ok: true, sessionId, ...(info ? { info } : {}) });
  return true;
}
