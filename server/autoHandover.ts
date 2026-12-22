import { execFile } from "node:child_process";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ServerConfig } from "./config.js";
import { dbPathForProfile } from "./botActivity.js";
import { rotateCanonicalChatTitle } from "./botChat.js";
import { loadApprovals, visibleApprovals } from "./approvals.js";
import { getPushDataDir, isBotPrivateOnServer, verifyHermesSession } from "./push.js";
import { isSameOriginRequest } from "./security.js";

const execFileAsync = promisify(execFile);

const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const SESSION_ID_RE = /^[A-Za-z0-9_.:-]{1,200}$/;

export const DEFAULT_MIN_MESSAGES = 250;
export const DEFAULT_IDLE_MINUTES = 30;
export const DEFAULT_RUN_HOUR = 4; // 04:00 local time
const MAX_BOTS_PER_NIGHT = 3;
const CHECK_INTERVAL_MS = 15 * 60_000;

export const AUTO_HANDOVER_REQUEST =
  "📋 Übergabe für einen neuen Chat: Fasse kurz zusammen, was du im neuen Chat wissen musst – offene Aufgaben, laufende Themen, getroffene Entscheidungen und wichtige Fakten. Höchstens 10 Stichpunkte, keine Werkzeuge, keine Rückfragen, keine Einleitung.";

export function buildAutoHandoverMessage(summary: string): string {
  const cleaned = summary
    .replace(/\[(?:SUMMARY|REACT|PACKAGE_CARD|DEAL_CARD|POCKET_PAGE|CHECKLIST|VERIFY_REQUEST|BROWSER_HELP):[^\]]*\]/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 4000);
  return `📋 Automatische Übergabe aus dem letzten Chat:\n\n${cleaned}\n\nDas ist der aktuelle Stand für diesen neuen Chat. Bestätige nur kurz in einem Satz.`;
}

export interface AutoHandoverEvent {
  at: number;
  bot: string;
  oldSessionId: string;
  newSessionId?: string;
  messageCount: number;
  ok: boolean;
  error?: string;
}

export interface AutoHandoverState {
  enabled: boolean;
  hour: number;
  minMessages: number;
  idleMinutes: number;
  lastRunAt: number | null;
  handedOverSessionIds: string[];
  history: AutoHandoverEvent[];
}

const DEFAULT_STATE: AutoHandoverState = {
  enabled: true,
  hour: DEFAULT_RUN_HOUR,
  minMessages: DEFAULT_MIN_MESSAGES,
  idleMinutes: DEFAULT_IDLE_MINUTES,
  lastRunAt: null,
  handedOverSessionIds: [],
  history: [],
};

function stateFilePath(dataDir = getPushDataDir()): string {
  return path.join(dataDir, "auto-handover.json");
}

export function loadAutoHandoverState(dataDir = getPushDataDir()): AutoHandoverState {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFilePath(dataDir), "utf8")) as Partial<AutoHandoverState>;
    return {
      enabled: typeof raw.enabled === "boolean" ? raw.enabled : DEFAULT_STATE.enabled,
      hour: typeof raw.hour === "number" && raw.hour >= 0 && raw.hour <= 23 ? Math.floor(raw.hour) : DEFAULT_RUN_HOUR,
      minMessages:
        typeof raw.minMessages === "number" && raw.minMessages >= 50
          ? Math.floor(raw.minMessages)
          : DEFAULT_MIN_MESSAGES,
      idleMinutes:
        typeof raw.idleMinutes === "number" && raw.idleMinutes >= 5
          ? Math.floor(raw.idleMinutes)
          : DEFAULT_IDLE_MINUTES,
      lastRunAt: typeof raw.lastRunAt === "number" ? raw.lastRunAt : null,
      handedOverSessionIds: Array.isArray(raw.handedOverSessionIds)
        ? raw.handedOverSessionIds.filter((s): s is string => typeof s === "string").slice(-50)
        : [],
      history: Array.isArray(raw.history) ? raw.history.slice(-20) : [],
    };
  } catch {
    return { ...DEFAULT_STATE, handedOverSessionIds: [], history: [] };
  }
}

export function saveAutoHandoverState(state: AutoHandoverState, dataDir = getPushDataDir()): void {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const fp = stateFilePath(dataDir);
  const tmp = `${fp}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
  fs.writeFileSync(
    tmp,
    JSON.stringify(
      {
        ...state,
        handedOverSessionIds: state.handedOverSessionIds.slice(-50),
        history: state.history.slice(-20),
      },
      null,
      2
    ) + "\n",
    { mode: 0o600 }
  );
  fs.renameSync(tmp, fp);
}

export interface HandoverCandidate {
  bot: string;
  sessionId: string;
  messageCount: number;
  lastActiveMs: number;
  lastRole: string;
  lastContent: string;
  isPrivate: boolean;
  hasPendingApproval: boolean;
  alreadyHandedOver: boolean;
}

const OPEN_INTERACTIVE_TAG_RE = /\[(?:VERIFY_REQUEST|CHOICE_CARD|SECRET_REQUEST|VAULT_REQUEST|BROWSER_HELP):/i;

/** Pure guardrail check: returns null when safe & eligible, otherwise a short skip reason. */
export function evaluateHandoverCandidate(
  c: HandoverCandidate,
  opts: { nowMs: number; minMessages: number; idleMinutes: number }
): string | null {
  if (c.isPrivate) return "private_bot";
  if (c.hasPendingApproval) return "pending_approval";
  if (c.alreadyHandedOver) return "already_handed_over";
  if (c.messageCount < opts.minMessages) return "below_threshold";
  if (opts.nowMs - c.lastActiveMs < opts.idleMinutes * 60_000) return "recently_active";
  const trimmed = (c.lastContent || "").trim();
  if (OPEN_INTERACTIVE_TAG_RE.test(trimmed)) return "open_interactive_request";
  if (c.lastRole === "assistant" && trimmed.endsWith("?")) return "open_bot_question";
  return null;
}

function resolveHermesBinary(): string {
  const candidates = [
    process.env.HERMES_BIN?.trim(),
    path.join(os.homedir(), ".local", "bin", "hermes"),
    "/usr/local/bin/hermes",
    "hermes",
  ].filter((x): x is string => Boolean(x));
  for (const bin of candidates) {
    if (bin === "hermes" || fs.existsSync(bin)) return bin;
  }
  return "hermes";
}

function hermesHome(): string {
  return process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
}

function listProfileNames(): string[] {
  const names: string[] = [];
  if (fs.existsSync(path.join(hermesHome(), "state.db"))) {
    names.push("default");
  }
  const dir = path.join(hermesHome(), "profiles");
  try {
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && SAFE_PROFILE_NAME_RE.test(e.name))
      .map((e) => e.name)
      .sort();
    names.push(...entries);
  } catch {
    // profiles dir may not exist
  }
  return names;
}

async function inspectMainChat(bot: string): Promise<{
  sessionId: string;
  messageCount: number;
  lastActiveMs: number;
  lastRole: string;
  lastContent: string;
} | null> {
  const dbPath = dbPathForProfile(hermesHome(), bot);
  if (!dbPath || !fs.existsSync(dbPath)) return null;
  const sql =
    "SELECT s.id, " +
    "(SELECT COUNT(*) FROM messages m WHERE m.session_id = s.id), " +
    "COALESCE((SELECT MAX(m.timestamp) FROM messages m WHERE m.session_id = s.id AND m.role IN ('user','assistant') AND TRIM(COALESCE(m.content,'')) <> '' AND COALESCE(m.display_kind,'') <> 'internal_notification' AND UPPER(TRIM(m.content)) NOT IN ('[SILENT]', 'NO_REPLY', '[NO_REPLY]')), (SELECT MAX(m.timestamp) FROM messages m WHERE m.session_id = s.id), s.started_at, 0), " +
    "COALESCE((SELECT p.role FROM messages p WHERE p.session_id = s.id AND p.role IN ('user','assistant') AND TRIM(COALESCE(p.content,'')) <> '' AND COALESCE(p.display_kind,'') <> 'internal_notification' AND UPPER(TRIM(p.content)) NOT IN ('[SILENT]', 'NO_REPLY', '[NO_REPLY]') ORDER BY p.id DESC LIMIT 1),''), " +
    "replace(replace(COALESCE((SELECT substr(p.content, -400) FROM messages p WHERE p.session_id = s.id AND p.role IN ('user','assistant') AND TRIM(COALESCE(p.content,'')) <> '' AND COALESCE(p.display_kind,'') <> 'internal_notification' AND UPPER(TRIM(p.content)) NOT IN ('[SILENT]', 'NO_REPLY', '[NO_REPLY]') ORDER BY p.id DESC LIMIT 1),''), char(10), ' '), char(31), ' ') " +
    "FROM sessions s WHERE COALESCE(s.archived,0) = 0 AND s.source IN ('local','gui') " +
    "AND COALESCE(s.title,'') NOT LIKE 'Archiv · %' " +
    "AND (s.title = 'Bot Chat' OR (EXISTS (SELECT 1 FROM messages u WHERE u.session_id = s.id AND u.role = 'user') " +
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
    const [sessionId = "", countStr = "0", tsStr = "0", lastRole = "", lastContent = ""] = line.split("\u001f");
    if (!SESSION_ID_RE.test(sessionId)) return null;
    const rawTs = Number(tsStr) || 0;
    const lastActiveMs = rawTs > 1e12 ? rawTs : rawTs * 1000;
    return {
      sessionId,
      messageCount: Number(countStr) || 0,
      lastActiveMs,
      lastRole,
      lastContent,
    };
  } catch {
    return null;
  }
}

async function findNewestSessionAfterHandover(
  bot: string,
  oldSessionId: string,
  minStartedAtSec = 0
): Promise<string | null> {
  const dbPath = dbPathForProfile(hermesHome(), bot);
  if (!dbPath || !fs.existsSync(dbPath) || !SESSION_ID_RE.test(oldSessionId)) return null;
  const safeMinStart = Math.max(0, Math.floor(minStartedAtSec));
  const sql =
    "SELECT s.id FROM sessions s " +
    `WHERE COALESCE(s.archived,0) = 0 AND s.source IN ('local','gui') AND s.id <> '${oldSessionId}' ` +
    "AND COALESCE(s.title,'') NOT LIKE 'Archiv · %' " +
    (safeMinStart > 0 ? `AND COALESCE(s.started_at, 0) >= ${safeMinStart} ` : "") +
    "ORDER BY s.started_at DESC LIMIT 1";
  try {
    const { stdout } = await execFileAsync(
      "sqlite3",
      ["-readonly", "-cmd", ".timeout 2000", dbPath, sql],
      { timeout: 3000, maxBuffer: 4096 }
    );
    const id = (stdout || "").trim();
    return SESSION_ID_RE.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function buildArchiveChatTitle(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `Archiv · Bot Chat (${dd}.${mm}. ${hh}:${min})`;
}

async function runHermesChat(bot: string, args: string[]): Promise<string> {
  const bin = resolveHermesBinary();
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (bot && bot !== "default") {
    env.HERMES_PROFILE = bot;
    env.HERMES_HOME = path.join(hermesHome(), "profiles", bot);
  } else {
    env.HERMES_HOME = hermesHome();
  }
  const { stdout } = await execFileAsync(bin, args, {
    timeout: 120_000,
    maxBuffer: 2 * 1024 * 1024,
    env,
  });
  return (stdout || "").trim();
}

export async function runAutoHandoverPass(nowMs = Date.now(), dataDir = getPushDataDir()): Promise<AutoHandoverEvent[]> {
  const state = loadAutoHandoverState(dataDir);
  if (!state.enabled) return [];

  const pendingBots = new Set(
    visibleApprovals(loadApprovals(dataDir), nowMs)
      .filter((a) => a.status === "pending")
      .map((a) => a.bot)
  );
  const profiles = listProfileNames();
  const events: AutoHandoverEvent[] = [];
  let executed = 0;

  for (const bot of profiles) {
    if (executed >= MAX_BOTS_PER_NIGHT) break;
    const info = await inspectMainChat(bot);
    if (!info) continue;

    const skipReason = evaluateHandoverCandidate(
      {
        bot,
        sessionId: info.sessionId,
        messageCount: info.messageCount,
        lastActiveMs: info.lastActiveMs,
        lastRole: info.lastRole,
        lastContent: info.lastContent,
        isPrivate: isBotPrivateOnServer(bot),
        hasPendingApproval: pendingBots.has(bot),
        // Never stay permanently locked out if a previously unrotated session kept growing past 2x threshold
        alreadyHandedOver:
          state.handedOverSessionIds.includes(info.sessionId) && info.messageCount < state.minMessages * 2,
      },
      { nowMs, minMessages: state.minMessages, idleMinutes: state.idleMinutes }
    );
    if (skipReason) continue;

    executed += 1;
    try {
      const rawSummary = await runHermesChat(bot, [
        "chat",
        "--resume",
        info.sessionId,
        "-q",
        AUTO_HANDOVER_REQUEST,
        "-Q",
      ]);
      const summary = rawSummary
        .replace(/^↪\s*restored workspace dir:[^\r\n]*\r?\n?/i, "")
        .trim();
      if (!summary || summary.length < 20) {
        throw new Error("empty_summary");
      }
      const handoverStartSec = Math.floor(Date.now() / 1000) - 2;
      // Use --source gui (accepted by Hermes session.create and picked up by botChat.ts)
      // and omit --max-turns so the fresh chat does not freeze a 1-turn limit on future replies.
      await runHermesChat(bot, [
        "chat",
        "-q",
        buildAutoHandoverMessage(summary),
        "-Q",
        "--source",
        "gui",
      ]);
      // Atomically rotate the canonical "Bot Chat" title onto the new slim session in SQLite
      // so scheduled routines deliver into the new chat instead of reviving the archived giant session.
      const newSessionId = await findNewestSessionAfterHandover(bot, info.sessionId, handoverStartSec);
      if (!newSessionId) {
        throw new Error("new_session_not_found");
      }
      const archiveTitle = buildArchiveChatTitle(Date.now());
      const rotated = await rotateCanonicalChatTitle(bot, "Bot Chat", newSessionId, archiveTitle);
      if (!rotated) {
        throw new Error("rotate_canonical_title_failed");
      }
      state.handedOverSessionIds.push(info.sessionId);
      const ev: AutoHandoverEvent = {
        at: Date.now(),
        bot,
        oldSessionId: info.sessionId,
        ...(newSessionId ? { newSessionId } : {}),
        messageCount: info.messageCount,
        ok: true,
      };
      state.history.push(ev);
      events.push(ev);
      console.log(`[hermes-pocket] auto-handover ok for ${bot} (${info.messageCount} msgs)`);
    } catch (err) {
      const stderr =
        err && typeof err === "object" && "stderr" in err && typeof (err as { stderr?: unknown }).stderr === "string"
          ? (err as { stderr: string }).stderr.trim()
          : "";
      const rawMsg = stderr || (err instanceof Error ? err.message : String(err));
      const msg = rawMsg.replace(/\s+/g, " ").trim();
      const ev: AutoHandoverEvent = {
        at: Date.now(),
        bot,
        oldSessionId: info.sessionId,
        messageCount: info.messageCount,
        ok: false,
        error: msg.slice(0, 180),
      };
      state.history.push(ev);
      events.push(ev);
      console.warn(`[hermes-pocket] auto-handover failed for ${bot}: ${msg.slice(0, 180)}`);
    }
  }

  // Reload fresh state before saving so concurrent PATCH edits (e.g. enabled: false) are preserved
  const freshState = loadAutoHandoverState(dataDir);
  const mergedHanded = Array.from(new Set([...freshState.handedOverSessionIds, ...state.handedOverSessionIds]));
  const mergedHistory = [...freshState.history, ...events];
  saveAutoHandoverState(
    {
      ...freshState,
      lastRunAt: nowMs,
      handedOverSessionIds: mergedHanded,
      history: mergedHistory,
    },
    dataDir
  );
  return events;
}

function sameLocalDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function startAutoHandover(): { stop: () => void } {
  let running = false;
  const tick = async () => {
    if (running) return;
    const state = loadAutoHandoverState();
    if (!state.enabled) return;
    const now = new Date();
    if (now.getHours() !== state.hour) return;
    if (state.lastRunAt && sameLocalDay(state.lastRunAt, now.getTime())) return;
    running = true;
    try {
      await runAutoHandoverPass(now.getTime());
    } catch (err) {
      console.error("[hermes-pocket] auto-handover tick error:", err instanceof Error ? err.message : String(err));
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => {
    void tick();
  }, CHECK_INTERVAL_MS);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 8192) throw new Error("BODY_TOO_LARGE");
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("INVALID_JSON");
  return parsed as Record<string, unknown>;
}

export async function handleAutoHandoverRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  pathname: string
): Promise<boolean> {
  if (pathname !== "/api/pocket/auto-handover") return false;
  const method = (req.method || "GET").toUpperCase();
  const authed = await verifyHermesSession(req, config);
  if (!authed) {
    sendJson(res, 401, { error: "unauthorized" });
    return true;
  }

  if (method === "GET") {
    const state = loadAutoHandoverState();
    sendJson(res, 200, {
      ok: true,
      enabled: state.enabled,
      hour: state.hour,
      minMessages: state.minMessages,
      idleMinutes: state.idleMinutes,
      lastRunAt: state.lastRunAt,
      history: state.history.slice(-10).reverse(),
    });
    return true;
  }

  if (method === "PATCH") {
    if (!isSameOriginRequest(req)) {
      sendJson(res, 403, { error: "cross_origin_forbidden" });
      return true;
    }
    try {
      const body = await readJsonBody(req);
      const state = loadAutoHandoverState();
      if (typeof body.enabled === "boolean") {
        state.enabled = body.enabled;
      }
      saveAutoHandoverState(state);
      sendJson(res, 200, {
        ok: true,
        enabled: state.enabled,
        hour: state.hour,
        minMessages: state.minMessages,
        idleMinutes: state.idleMinutes,
        lastRunAt: state.lastRunAt,
        history: state.history.slice(-10).reverse(),
      });
    } catch {
      sendJson(res, 400, { error: "invalid_payload" });
    }
    return true;
  }

  sendJson(res, 405, { error: "method_not_allowed" });
  return true;
}
