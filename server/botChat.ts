import { execFile } from "node:child_process";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ServerConfig } from "./config.js";
import { dbPathForProfile } from "./botActivity.js";
import { verifyHermesSession } from "./push.js";
import { isSameOriginRequest } from "./security.js";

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

const canonicalIdCache = new Map<string, { fp: string; value: string | null }>();
const canonicalInfoCache = new Map<string, { fp: string; value: { sessionId: string; info: CanonicalChatInfo } | null }>();
const chatInfoCache = new Map<string, { fp: string; value: CanonicalChatInfo | null }>();

function dbFingerprint(dbPath: string): string | null {
  try {
    const db = fs.statSync(dbPath);
    let walMtime = 0;
    let walSize = 0;
    try {
      const wal = fs.statSync(`${dbPath}-wal`);
      walMtime = wal.mtimeMs;
      walSize = wal.size;
    } catch {
      // no WAL file
    }
    return `${db.mtimeMs}:${db.size}:${walMtime}:${walSize}`;
  } catch {
    return null;
  }
}

function setBoundedCache<T>(map: Map<string, T>, key: string, value: T, maxSize = 256): void {
  if (map.size >= maxSize) {
    const first = map.keys().next().value;
    if (first !== undefined) map.delete(first);
  }
  map.set(key, value);
}

async function queryCanonicalId(dbPath: string, title: string): Promise<string | null> {
  const fp = dbFingerprint(dbPath);
  const cacheKey = `${dbPath}\0${title}`;
  if (fp) {
    const cached = canonicalIdCache.get(cacheKey);
    if (cached && cached.fp === fp) return cached.value;
  }
  // `title` is one of BOT_CHAT_TITLES (validated by the caller), so it is safe to inline.
  const sql =
    "SELECT s.id FROM sessions s WHERE COALESCE(s.archived,0) = 0 AND s.source IN ('local','gui') " +
    "AND COALESCE(s.title,'') NOT LIKE 'Archiv · %' " +
    "AND (s.title = '" +
    title +
    "' OR (s.source = 'gui' AND COALESCE(s.title,'') = '') " +
    "OR (EXISTS (SELECT 1 FROM messages u WHERE u.session_id = s.id AND u.role = 'user') " +
    "AND COALESCE((SELECT substr(f.content,1,13) FROM messages f WHERE f.session_id = s.id AND f.role = 'user' ORDER BY f.id LIMIT 1),'') <> 'Message from ')) " +
    "ORDER BY COALESCE((SELECT MAX(m.timestamp) FROM messages m WHERE m.session_id = s.id), s.started_at) DESC LIMIT 1";
  try {
    const { stdout } = await execFileAsync("sqlite3", ["-readonly", "-cmd", ".timeout 2000", dbPath, sql], {
      timeout: 3000,
      maxBuffer: 4096,
    });
    const id = (stdout || "").trim();
    const result = SESSION_ID_RE.test(id) ? id : null;
    if (fp) setBoundedCache(canonicalIdCache, cacheKey, { fp, value: result });
    return result;
  } catch {
    return null;
  }
}

const VISIBLE_PREVIEW_FILTER =
  "p.role IN ('user','assistant') AND TRIM(COALESCE(p.content,'')) <> '' " +
  "AND COALESCE(p.display_kind,'') <> 'internal_notification' " +
  "AND UPPER(TRIM(p.content)) NOT IN ('[SILENT]', 'NO_REPLY', '[NO_REPLY]') " +
  "AND p.content NOT LIKE '%[CONTEXT COMPACTION%' " +
  // a routine's raw result handed to the bot: the bot's own message follows (or it stays silent)
  "AND NOT (p.role = 'user' AND p.content LIKE '[Cronjob \"%')";

/** Single-query lookup returning both canonical session ID and info (halves sqlite3 subprocess spawns on polling). */
async function queryCanonicalWithInfo(
  dbPath: string,
  title: string
): Promise<{ sessionId: string; info: CanonicalChatInfo } | null> {
  const fp = dbFingerprint(dbPath);
  const cacheKey = `${dbPath}\0${title}`;
  if (fp) {
    const cached = canonicalInfoCache.get(cacheKey);
    if (cached && cached.fp === fp) return cached.value;
  }
  const sql =
    "SELECT s.id, COALESCE(s.title,''), " +
    "COALESCE((SELECT MAX(m.timestamp) FROM messages m WHERE m.session_id = s.id), s.started_at, 0), " +
    "(SELECT COUNT(*) FROM messages m WHERE m.session_id = s.id), " +
    `COALESCE((SELECT p.role FROM messages p WHERE p.session_id = s.id AND ${VISIBLE_PREVIEW_FILTER} ORDER BY p.id DESC LIMIT 1),''), ` +
    `replace(replace(COALESCE((SELECT substr(p.content,1,600) FROM messages p WHERE p.session_id = s.id AND ${VISIBLE_PREVIEW_FILTER} ORDER BY p.id DESC LIMIT 1),''), char(10), ' '), char(31), ' ') ` +
    "FROM sessions s WHERE COALESCE(s.archived,0) = 0 AND s.source IN ('local','gui') " +
    "AND COALESCE(s.title,'') NOT LIKE 'Archiv · %' " +
    "AND (s.title = '" +
    title +
    "' OR (s.source = 'gui' AND COALESCE(s.title,'') = '') " +
    "OR (EXISTS (SELECT 1 FROM messages u WHERE u.session_id = s.id AND u.role = 'user') " +
    "AND COALESCE((SELECT substr(f.content,1,13) FROM messages f WHERE f.session_id = s.id AND f.role = 'user' ORDER BY f.id LIMIT 1),'') <> 'Message from ')) " +
    "ORDER BY COALESCE((SELECT MAX(m.timestamp) FROM messages m WHERE m.session_id = s.id), s.started_at) DESC LIMIT 1";
  try {
    const { stdout } = await execFileAsync(
      "sqlite3",
      ["-readonly", "-cmd", ".timeout 2000", "-separator", "\u001f", dbPath, sql],
      {
        timeout: 3000,
        maxBuffer: 65536,
      }
    );
    const line = (stdout || "").replace(/\r?\n$/, "");
    if (!line) return null;
    const [sessionId = "", chatTitle = "", last = "0", count = "0", role = "", content = ""] = line.split("\u001f");
    if (!SESSION_ID_RE.test(sessionId)) return null;
    if (!chatTitle && last === "0") return null;
    const result = {
      sessionId,
      info: {
        title: chatTitle,
        lastActive: Number(last) || 0,
        messageCount: Number(count) || 0,
        preview: previewLine(role, content),
      },
    };
    if (fp) setBoundedCache(canonicalInfoCache, cacheKey, { fp, value: result });
    return result;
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
  const fp = dbFingerprint(dbPath);
  const cacheKey = `${dbPath}\0${sessionId}`;
  if (fp) {
    const cached = chatInfoCache.get(cacheKey);
    if (cached && cached.fp === fp) return cached.value;
  }
  const sql =
    "SELECT COALESCE(s.title,''), COALESCE((SELECT MAX(m.timestamp) FROM messages m WHERE m.session_id = s.id), s.started_at, 0), " +
    // all rows, like the session list's message_count the read cursors were built from
    "(SELECT COUNT(*) FROM messages m WHERE m.session_id = s.id), " +
    `COALESCE((SELECT p.role FROM messages p WHERE p.session_id = s.id AND ${VISIBLE_PREVIEW_FILTER} ORDER BY p.id DESC LIMIT 1),''), ` +
    `replace(replace(COALESCE((SELECT substr(p.content,1,600) FROM messages p WHERE p.session_id = s.id AND ${VISIBLE_PREVIEW_FILTER} ORDER BY p.id DESC LIMIT 1),''), char(10), ' '), char(31), ' ') ` +
    "FROM sessions s WHERE s.id = '" +
    sessionId +
    "' LIMIT 1";
  try {
    const { stdout } = await execFileAsync(
      "sqlite3",
      ["-readonly", "-cmd", ".timeout 2000", "-separator", "\u001f", dbPath, sql],
      {
        timeout: 3000,
        maxBuffer: 65536,
      }
    );
    const [title = "", last = "0", count = "0", role = "", content = ""] = (stdout || "").replace(/\r?\n$/, "").split("\u001f");
    if (!title && last === "0") return null;
    const result: CanonicalChatInfo = {
      title,
      lastActive: Number(last) || 0,
      messageCount: Number(count) || 0,
      preview: previewLine(role, content),
    };
    if (fp) setBoundedCache(chatInfoCache, cacheKey, { fp, value: result });
    return result;
  } catch {
    return null;
  }
}

export interface ChatTailMessage {
  id: number;
  role: string;
  content: string;
  timestamp: number | null;
}

/** SQL for the chat's first user message plus its newest `limit` user/assistant messages, oldest first, as JSON. */
export function chatTailSql(sessionId: string, limit: number): string {
  const sid = sessionId.replace(/'/g, "''");
  const n = Math.max(1, Math.min(50, Math.floor(limit)));
  return (
    "SELECT json_group_array(json_object('id',id,'role',role,'content',substr(COALESCE(content,''),1,6000),'timestamp',timestamp)) FROM (" +
    `SELECT * FROM (SELECT id,role,content,timestamp FROM messages WHERE session_id='${sid}' AND role='user' ORDER BY id LIMIT 1) ` +
    `UNION SELECT * FROM (SELECT id,role,content,timestamp FROM messages WHERE session_id='${sid}' AND role IN ('user','assistant') ORDER BY id DESC LIMIT ${n}) ` +
    "ORDER BY id)"
  );
}

/**
 * The end of a chat (plus its first user message, which tells a group-room turn apart) for the unread check:
 * a few KB instead of the whole history, which the list API returns at up to ~1.5 MB for a long chat.
 */
export async function readChatTail(
  profile: string,
  sessionId: string,
  limit = 12,
  opts: { hermesHome?: string } = {}
): Promise<ChatTailMessage[] | null> {
  if (!SAFE_PROFILE_NAME_RE.test(profile) || !SESSION_ID_RE.test(sessionId)) return null;
  const hermesHome = opts.hermesHome || process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
  try {
    const { stdout } = await execFileAsync(
      "sqlite3",
      ["-readonly", "-cmd", ".timeout 2000", dbPathForProfile(hermesHome, profile), chatTailSql(sessionId, limit)],
      {
        timeout: 3000,
        maxBuffer: 2 * 1024 * 1024,
      }
    );
    const parsed = JSON.parse((stdout || "").trim() || "[]") as ChatTailMessage[];
    return Array.isArray(parsed) ? parsed.sort((a, b) => a.id - b.id) : null;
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

export async function readCanonicalChatWithInfo(
  profile: string,
  title: string,
  opts: { hermesHome?: string } = {}
): Promise<{ sessionId: string; info: CanonicalChatInfo } | null> {
  if (!SAFE_PROFILE_NAME_RE.test(profile)) return null;
  if (!(BOT_CHAT_TITLES as readonly string[]).includes(title)) return null;
  const hermesHome = opts.hermesHome || process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
  return queryCanonicalWithInfo(dbPathForProfile(hermesHome, profile), title);
}

function sqlQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Atomically rotates the canonical title ("Bot Chat" / "Privater Chat") onto `newSessionId`
 * and renames any older session carrying that title to `archiveTitle`.
 * This guarantees scheduled routines deliver into the new slim session instead of reviving
 * an old multi-thousand-message chat.
 */
export async function rotateCanonicalChatTitle(
  profile: string,
  canonicalTitle: string,
  newSessionId: string,
  archiveTitle: string,
  opts: { hermesHome?: string } = {}
): Promise<boolean> {
  if (!SAFE_PROFILE_NAME_RE.test(profile)) return false;
  if (!(BOT_CHAT_TITLES as readonly string[]).includes(canonicalTitle)) return false;
  if (!SESSION_ID_RE.test(newSessionId)) return false;
  const safeArchive = archiveTitle.replace(/[\r\n\0]/g, " ").trim().slice(0, 120);
  if (!safeArchive || safeArchive === canonicalTitle) return false;

  const hermesHome = opts.hermesHome || process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
  const dbPath = dbPathForProfile(hermesHome, profile);
  if (!fs.existsSync(dbPath)) return false;

  const shortSuffix = sqlQuote(` · ${newSessionId.slice(-6)}`);
  const sql =
    "BEGIN IMMEDIATE; " +
    `UPDATE sessions SET title = CASE ` +
    `WHEN NOT EXISTS (SELECT 1 FROM sessions s2 WHERE s2.title = ${sqlQuote(safeArchive)}) THEN ${sqlQuote(safeArchive)} ` +
    `WHEN NOT EXISTS (SELECT 1 FROM sessions s2 WHERE s2.title = ${sqlQuote(safeArchive)} || ' · ' || substr(sessions.id, -6)) THEN ${sqlQuote(safeArchive)} || ' · ' || substr(sessions.id, -6) ` +
    `ELSE ${sqlQuote(safeArchive)} || ' · ' || substr(sessions.id, -12) || ${shortSuffix} END ` +
    `WHERE title = ${sqlQuote(canonicalTitle)} AND id <> ${sqlQuote(newSessionId)} AND EXISTS (SELECT 1 FROM sessions WHERE id = ${sqlQuote(newSessionId)}); ` +
    `UPDATE sessions SET title = ${sqlQuote(canonicalTitle)} WHERE id = ${sqlQuote(newSessionId)}; ` +
    "SELECT changes(); " +
    "COMMIT;";
  try {
    const { stdout } = await execFileAsync("sqlite3", ["-cmd", ".timeout 5000", dbPath, sql], {
      timeout: 6000,
      maxBuffer: 4096,
    });
    const updatedRows = Number((stdout || "").trim().split(/\r?\n/).pop() || "0");
    if (!Number.isFinite(updatedRows) || updatedRows < 1) {
      return false;
    }
    canonicalIdCache.delete(`${dbPath}\0${canonicalTitle}`);
    canonicalInfoCache.delete(`${dbPath}\0${canonicalTitle}`);
    chatInfoCache.delete(`${dbPath}\0${newSessionId}`);
    return true;
  } catch (err) {
    console.warn(
      `[hermes-pocket] rotateCanonicalChatTitle failed for ${profile}:`,
      err instanceof Error ? err.message : String(err)
    );
    return false;
  }
}

async function readSmallJsonBody(req: IncomingMessage, maxBytes = 8192): Promise<Record<string, unknown> | null> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) return null;
    chunks.push(buf);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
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
  const method = (req.method || "GET").toUpperCase();
  if (method === "POST") {
    if (!isSameOriginRequest(req)) {
      send(403, { error: "forbidden_origin" });
      return true;
    }
    if (!(await verifyHermesSession(req, config))) {
      send(401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
      return true;
    }
    const body = await readSmallJsonBody(req);
    const profile = typeof body?.profile === "string" ? body.profile.trim() : "";
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
    const title = typeof body?.title === "string" && body.title.trim() ? body.title.trim() : "Bot Chat";
    const now = new Date();
    const datePart = now.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
    const timePart = now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    const archiveTitle =
      typeof body?.archiveTitle === "string" && body.archiveTitle.trim()
        ? body.archiveTitle.trim()
        : `Archiv · ${title} (${datePart} ${timePart})`;
    const ok = await rotateCanonicalChatTitle(profile, title, sessionId, archiveTitle);
    send(ok ? 200 : 400, ok ? { ok: true, profile, sessionId, title } : { error: "rotate_failed" });
    return true;
  }
  if (method !== "GET") {
    send(405, { error: "method_not_allowed" });
    return true;
  }
  if (!(await verifyHermesSession(req, config))) {
    send(401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }
  // `bots=a,b,c&private=c`: the main chat of every listed bot in one request (the bot list asked once per
  // bot every 15 s). Private bots use their own chat title.
  const botsParam = parsedUrl.searchParams.get("bots");
  if (botsParam !== null) {
    const names = botsParam.split(",").map((s) => s.trim()).filter((s) => SAFE_PROFILE_NAME_RE.test(s)).slice(0, 60);
    const privateSet = new Set((parsedUrl.searchParams.get("private") || "").split(",").map((s) => s.trim()));
    const chats: Record<string, { sessionId: string; info: CanonicalChatInfo } | null> = {};
    await Promise.all(
      names.map(async (name) => {
        chats[name] = await readCanonicalChatWithInfo(name, privateSet.has(name) ? "Privater Chat" : "Bot Chat");
      })
    );
    send(200, { ok: true, chats });
    return true;
  }
  const profile = parsedUrl.searchParams.get("profile") || "";
  // `session=<id>`: only the stamp of that one chat (newest message time and count), so an open chat can ask
  // cheaply whether anything changed instead of downloading its whole history every few seconds.
  const stampFor = parsedUrl.searchParams.get("session") || "";
  // `session=<id>&tail=<n>`: the chat's end for the unread check (see readChatTail)
  const tail = Number(parsedUrl.searchParams.get("tail") || 0);
  if (stampFor && tail > 0) {
    const messages = await readChatTail(profile, stampFor, tail);
    send(messages ? 200 : 404, messages ? { ok: true, messages } : { error: "not_found" });
    return true;
  }
  if (stampFor) {
    const info = SESSION_ID_RE.test(stampFor) ? await readCanonicalChatInfo(profile, stampFor) : null;
    send(200, { ok: true, sessionId: info ? stampFor : null, ...(info ? { info: { lastActive: info.lastActive, messageCount: info.messageCount } } : {}) });
    return true;
  }
  const title = parsedUrl.searchParams.get("title") || "Bot Chat";
  if (parsedUrl.searchParams.get("info") === "1") {
    const combined = await readCanonicalChatWithInfo(profile, title);
    send(200, { ok: true, sessionId: combined?.sessionId ?? null, ...(combined?.info ? { info: combined.info } : {}) });
    return true;
  }
  const sessionId = await readCanonicalChatId(profile, title);
  send(200, { ok: true, sessionId });
  return true;
}
