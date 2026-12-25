import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { withBotEmoji } from "./botEmoji.js";
import {
  dispatchPushNotification,
  getPushBlockReason,
  hasActivePushSubscriptions,
  isClientCurrentlyForeground,
  recordBotPushSent,
  wasBotPushedRecently,
} from "./push.js";

const execFileAsync = promisify(execFile);

export interface WatchedDbMessageRow {
  id: number;
  session_id?: string | null;
  role: string;
  content: string | null;
  timestamp?: number | null;
  session_source?: string | null;
  session_title?: string | null;
  prev_user_content?: string | null;
}

export interface WatchedRoomEventRow {
  rowid: number;
  room_id: string;
  room_name?: string | null;
  kind?: string | null;
  actor_json?: string | null;
  payload_json?: string | null;
}

export interface PushWatcherOptions {
  hermesHome?: string;
  pollIntervalMs?: number;
  queryDb?: (dbPath: string, sql: string) => Promise<WatchedDbMessageRow[]>;
  queryRoomEvents?: (dbPath: string, sql: string) => Promise<WatchedRoomEventRow[]>;
  dispatch?: typeof dispatchPushNotification;
}

interface ProfileDbTarget {
  profileName: string;
  displayName: string;
  dbPath: string;
}

interface WatchedProfileState {
  lastFingerprint: string;
  lastSeenId: number;
  lastSeenRoomRowId: number;
  seeded: boolean;
}

function defaultDisplayName(profileName: string, profileDir?: string): string {
  if (profileName === "default") return "Hermes";
  if (profileDir) {
    try {
      const yamlPath = path.join(profileDir, "profile.yaml");
      if (fs.existsSync(yamlPath)) {
        const text = fs.readFileSync(yamlPath, "utf8");
        const titleMatch = text.match(/hermes-bots[\s\S]{0,160}?\btitle\s*:\s*["']?([^"'\r\n#]+)["']?/m);
        if (titleMatch?.[1]?.trim()) {
          return titleMatch[1].trim();
        }
        const match = text.match(/^\s*display_name\s*:\s*["']?([^"'\r\n#]+)["']?/m);
        if (match?.[1]?.trim()) {
          return match[1].trim();
        }
      }
    } catch {
      // fallback to formatted profile name
    }
  }
  const firstSegment = profileName.split(/[-_]/)[0] || profileName;
  return firstSegment.charAt(0).toUpperCase() + firstSegment.slice(1);
}

export function discoverHermesProfileDbs(hermesHome: string): ProfileDbTarget[] {
  const targets: ProfileDbTarget[] = [];
  const defaultDb = path.join(hermesHome, "state.db");
  if (fs.existsSync(defaultDb)) {
    targets.push({
      profileName: "default",
      displayName: "Hermes",
      dbPath: defaultDb,
    });
  }

  const profilesDir = path.join(hermesHome, "profiles");
  if (fs.existsSync(profilesDir)) {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(profilesDir, { withFileTypes: true });
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const name = entry.name;
      if (name.startsWith(".") || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(name)) continue;
      const profileDir = path.join(profilesDir, name);
      const dbPath = path.join(profileDir, "state.db");
      if (fs.existsSync(dbPath)) {
        targets.push({
          profileName: name,
          displayName: defaultDisplayName(name, profileDir),
          dbPath,
        });
      }
    }
  }
  return targets;
}

function getDbFingerprint(dbPath: string): string | null {
  try {
    const db = fs.statSync(dbPath);
    let walMtime = 0;
    let walSize = 0;
    try {
      const wal = fs.statSync(`${dbPath}-wal`);
      walMtime = wal.mtimeMs;
      walSize = wal.size;
    } catch {
      // optional WAL file
    }
    return `${db.mtimeMs}:${db.size}:${walMtime}:${walSize}`;
  } catch {
    return null;
  }
}

async function defaultQuerySqlite(dbPath: string, sql: string): Promise<WatchedDbMessageRow[]> {
  const { stdout } = await execFileAsync(
    "sqlite3",
    ["-readonly", "-cmd", ".timeout 2000", "-json", dbPath, sql],
    { timeout: 3000, maxBuffer: 1024 * 1024 }
  );
  const trimmed = (stdout || "").trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed) as unknown;
  return Array.isArray(parsed) ? (parsed as WatchedDbMessageRow[]) : [];
}

function isIncomingBotToBotDmText(rawText: string | null | undefined): boolean {
  const text = (rawText || "").trim();
  if (!text) return false;
  if (/^Message from\s+(?:🤖\s*)?[^:\n]{1,60}\(@[a-zA-Z0-9_-]+\)\s*:/i.test(text)) return true;
  if (/^\[(?:Direct message|DM|Bot-zu-Bot|From\s+@)/i.test(text)) return true;
  if (/"is_bot"\s*:\s*true/i.test(text)) return true;
  return false;
}

export function isNonNotifiableAssistantMessage(row: WatchedDbMessageRow): boolean {
  const source = (row.session_source || "").trim().toLowerCase();
  const title = (row.session_title || "").trim().toLowerCase();
  // Skip internal subagent sessions and isolated cron-only sessions (cron outputs
  // are delivered into the interactive Bot Chat as `Cronjob Response:` messages
  // where the user can actually see and reply to them).
  // "oneshot" = one-off `hermes -z` runs (e.g. picture generation for the app): never a chat message.
  // Chats over Telegram/Discord/Slack notify in those apps already; the app does not show them either.
  if (
    source === "subagent" ||
    source === "cron" ||
    source === "oneshot" ||
    source === "telegram" ||
    source === "discord" ||
    source === "slack" ||
    title.startsWith("subagent:")
  ) {
    return true;
  }
  // A bot's turn in a group room runs in its own "bot_room" session; the group push below covers it,
  // so it must not also pop up as a message from the bot's own chat.
  if (source === "bot_room" || title.startsWith("group:") || /^\[Discussion:/i.test((row.prev_user_content || "").trim())) {
    return true;
  }

  const text = (row.content || "").trim();
  if (!text) return true;

  // User-role rows are only notifiable when they are delivered Cronjob Responses
  // or Hermes 1.0 cron-delivered briefings containing a [POCKET_PAGE: ...] card in Bot Chat.
  if (row.role === "user") {
    if (/^Cronjob Response:\s*/i.test(text)) return false;
    if (
      /\[POCKET_PAGE:[^\]]+\]/i.test(text) &&
      !/^\[(?:Cronjob\s+"|IMPORTANT:|CONTEXT COMPACTION\b|PRIOR CONTEXT\b)/i.test(text)
    ) {
      return false;
    }
    return true;
  }

  if (/^(?:\[SILENT\]|NO_REPLY)$/i.test(text)) return true;
  if (/^\[CONTEXT COMPACTION\b/i.test(text)) return true;
  if (/^\[PRIOR CONTEXT\b/i.test(text)) return true;
  if (/---\s*END OF CONTEXT SUMMARY\s*[—–-]/i.test(text)) return true;
  if (/^(?:\[SILENT\]|\[?NO_REPLY\]?)$/i.test(text)) return true;
  if (/^\[IMPORTANT:\s*(?:\d+\s+)?background process/i.test(text)) return true;
  if (/^\[ASYNC DELEGATION\b/i.test(text)) return true;
  if (/\[INTERNAL NOTIFICATION\s*[—–-]\s*generated by the Hermes gateway\b/i.test(text)) return true;
  if (/\bbot_mode_dm\.py\b/i.test(text) && /--run-delivery|--author/i.test(text)) return true;
  if (/\{"outcome"\s*:\s*"Your teammate answered\."/i.test(text)) return true;

  // Nightly auto-handover prompts/confirmations run at 04:00 AM and must never wake the user with a push
  if (/^📋\s*(?:Automatische\s+)?Übergabe\b/i.test((row.prev_user_content || "").trim())) {
    return true;
  }

  // Replies triggered by an incoming bot-to-bot DM (e.g. Nina answering Mia)
  // are internal teammate chatter, not direct answers to the human user.
  if (
    isIncomingBotToBotDmText(row.prev_user_content) &&
    !/\[(?:POCKET_PAGE|PACKAGE_CARD|DEAL_CARD):/i.test(text)
  ) {
    return true;
  }

  // Reaction-only assistant turns (e.g. "[REACT: 👍]") should not trigger a push banner
  const withoutReactions = text.replace(/\[REACT:\s*[^\]]+\]/gi, "").trim();
  if (!withoutReactions) return true;

  // Replies triggered by an emoji reaction ("[REAKTION] ...") are short acknowledgements (e.g. "Alles klar, danke 👍")
  if (/^\[REAKTION\]\s*/i.test((row.prev_user_content || "").trim())) {
    return true;
  }

  return false;
}

export function formatPushPreview(rawText: string, maxLen = 160): string {
  // Strip Hermes Cronjob Response header/footer if present
  const unwrapped = (rawText || "")
    .replace(/^Cronjob Response:\s*[^\r\n]+\r?\n(?:\(job_id:\s*[^)]+\)\r?\n)?[-─]{3,}\s*\r?\n+/i, "")
    .replace(/\r?\n*To stop or manage this job,[\s\S]*$/i, "");

  const hasMedia = /(?:^|\s)MEDIA:\s*\/[^\s\r\n]+/i.test(unwrapped);
  const hasPage = /\[POCKET_PAGE:[^\]]+\]/i.test(unwrapped);
  const hasPackage = /\[PACKAGE_CARD:[^\]]+\]/i.test(unwrapped);

  const cleaned = unwrapped
    .replace(/\[(?:POCKET_PAGE|PACKAGE_CARD|DEAL_CARD|SECRET_REQUEST|VAULT_REQUEST|VERIFY_REQUEST|BROWSER_HELP|CHECKLIST|CHOICE_CARD|REACT):[^\]]*\]/gi, " ")
    .replace(/(?:^|\s)MEDIA:\s*\/[^\s\r\n]+/gi, " ")
    .replace(/```[\s\S]*?```/g, "[Code]")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_~`>#]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    if (hasMedia) return "Neues Bild gesendet";
    if (hasPage) return "Neues Briefing erstellt";
    if (hasPackage) return "Neues Paket-Update";
    if (/\[BROWSER_HELP/i.test(unwrapped)) return "Braucht dich kurz im Browser";
    return "Neue Nachricht";
  }
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

async function defaultQueryRoomSqlite(dbPath: string, sql: string): Promise<WatchedRoomEventRow[]> {
  const { stdout } = await execFileAsync(
    "sqlite3",
    ["-readonly", "-cmd", ".timeout 2000", "-json", dbPath, sql],
    { timeout: 3000, maxBuffer: 1024 * 1024 }
  );
  const trimmed = (stdout || "").trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed) as unknown;
  return Array.isArray(parsed) ? (parsed as WatchedRoomEventRow[]) : [];
}

export function extractGroupEventNotification(
  row: WatchedRoomEventRow
): { roomId: string; roomName: string; senderLabel: string; preview: string } | null {
  if (!row.room_id) return null;
  // Current Hermes writes "message.member" / "message.user" (older builds used "message" / "chat.message")
  if (row.kind && row.kind !== "message" && row.kind !== "chat.message" && !row.kind.startsWith("message.")) return null;

  let actor: Record<string, unknown> = {};
  if (row.actor_json) {
    try {
      const parsed = JSON.parse(row.actor_json) as unknown;
      if (parsed && typeof parsed === "object") actor = parsed as Record<string, unknown>;
    } catch {
      // ignore malformed json
    }
  }
  const actorKind = String(actor.kind || actor.type || actor.role || "").toLowerCase();
  if (actorKind === "user" || actorKind === "human" || actor.is_human === true) {
    return null;
  }

  let payload: Record<string, unknown> = {};
  if (row.payload_json) {
    try {
      const parsed = JSON.parse(row.payload_json) as unknown;
      if (parsed && typeof parsed === "object") payload = parsed as Record<string, unknown>;
    } catch {
      // ignore malformed json
    }
  }
  const rawText =
    (typeof payload.text === "string" && payload.text) ||
    (typeof payload.body === "string" && payload.body) ||
    (typeof payload.content === "string" && payload.content) ||
    "";
  const trimmed = rawText.trim();
  if (
    !trimmed ||
    /^(?:\[SILENT\]|\[?NO_REPLY\]?)$/i.test(trimmed) ||
    /^\[REAKTION\]/.test(trimmed) ||
    /^\[(?:CONTEXT COMPACTION|PRIOR CONTEXT)\b/i.test(trimmed) ||
    /---\s*END OF CONTEXT SUMMARY\s*[—–-]/i.test(trimmed)
  ) {
    return null;
  }
  if (!trimmed.replace(/\[REACT:[^\]]*\]/gi, "").trim()) return null;

  const senderRaw =
    (typeof actor.display_name === "string" && actor.display_name) ||
    (typeof actor.name === "string" && actor.name) ||
    (typeof actor.profile === "string" && actor.profile) ||
    "Bot";
  const senderLabel = senderRaw.trim().split(/[-_]/)[0];
  const formattedSender = senderLabel.charAt(0).toUpperCase() + senderLabel.slice(1);
  const roomName = (row.room_name || "").trim() || "Gruppe";

  const senderProfile = (typeof actor.profile === "string" && actor.profile) || (typeof actor.name === "string" && actor.name) || "";
  return {
    roomId: row.room_id,
    roomName,
    senderLabel: senderProfile ? withBotEmoji(formattedSender, senderProfile) : formattedSender,
    preview: formatPushPreview(trimmed, 140),
  };
}

/**
 * Watches Hermes profile SQLite databases (read-only, mtime-gated) and dispatches
 * Web Push notifications when a bot finishes a reply while the user's app is
 * backgrounded or locked on iOS.
 */
export function startHermesPushWatcher(options: PushWatcherOptions = {}): {
  stop: () => void;
  pollOnce: () => Promise<number>;
} {
  const hermesHome =
    options.hermesHome?.trim() ||
    process.env.HERMES_HOME?.trim() ||
    path.join(os.homedir(), ".hermes");
  const pollIntervalMs = options.pollIntervalMs ?? 4_000;
  const queryDb = options.queryDb ?? defaultQuerySqlite;
  const queryRoomEvents = options.queryRoomEvents ?? defaultQueryRoomSqlite;
  const dispatch = options.dispatch ?? dispatchPushNotification;

  const states = new Map<string, WatchedProfileState>();
  let cachedTargets: ProfileDbTarget[] = [];
  let cachedTargetsAt = 0;
  let running = false;
  let stopped = false;

  const pollOnce = async (): Promise<number> => {
    if (running || stopped) return 0;
    running = true;
    let pushedCount = 0;

    try {
      const now = Date.now();
      if (cachedTargets.length === 0 || now - cachedTargetsAt > 60_000) {
        cachedTargets = discoverHermesProfileDbs(hermesHome);
        cachedTargetsAt = now;
      }
      const targets = cachedTargets;
      for (const target of targets) {
        const fingerprint = getDbFingerprint(target.dbPath);
        if (!fingerprint) continue;

        const state = states.get(target.profileName);

        // First observation of this profile DB: seed high-water mark without sending old pushes.
        // If sqlite3 fails transiently (e.g. SQLITE_BUSY), leave unseeded so the next tick retries
        // instead of seeding lastSeenId=0 and pushing ancient history.
        if (!state || !state.seeded) {
          try {
            const rows = await queryDb(
              target.dbPath,
              "SELECT COALESCE(MAX(id), 0) AS id, 'system' AS role, '' AS content FROM messages;"
            );
            const maxId = Number(rows[0]?.id || 0);
            let maxRoomRowId = 0;
            if (target.profileName === "default") {
              try {
                const roomSeed = await queryRoomEvents(
                  target.dbPath,
                  "SELECT COALESCE(MAX(rowid), 0) AS rowid, '' AS room_id FROM hosted_room_events;"
                );
                maxRoomRowId = Number(roomSeed[0]?.rowid || 0);
              } catch (roomErr) {
                const errText = roomErr instanceof Error ? roomErr.message : String(roomErr);
                // Only ignore when hosted_room_events table does not exist yet; rethrow SQLITE_BUSY to retry seeding
                if (!/no such table/i.test(errText)) {
                  throw roomErr;
                }
              }
            }
            states.set(target.profileName, {
              lastFingerprint: fingerprint,
              lastSeenId: Number.isFinite(maxId) ? maxId : 0,
              lastSeenRoomRowId: Number.isFinite(maxRoomRowId) ? maxRoomRowId : 0,
              seeded: true,
            });
          } catch {
            // retry seeding on next poll tick
          }
          continue;
        }

        // Fast path: skip sqlite3 subprocess entirely if DB and WAL haven't been touched
        if (fingerprint === state.lastFingerprint) {
          continue;
        }

        const safeLastId = Math.max(0, Math.floor(state.lastSeenId));
        let rows: WatchedDbMessageRow[];
        try {
          rows = await queryDb(
            target.dbPath,
            `SELECT m.id, m.session_id, m.role, substr(COALESCE(m.content,''), 1, 4000) AS content, m.timestamp, s.source AS session_source, s.title AS session_title, (SELECT substr(COALESCE(u.content,''), 1, 1000) FROM messages u WHERE u.session_id = m.session_id AND u.role = 'user' AND u.id < m.id ORDER BY u.id DESC LIMIT 1) AS prev_user_content FROM messages m LEFT JOIN sessions s ON s.id = m.session_id WHERE m.id > ${safeLastId} AND (m.role = 'assistant' OR (m.role = 'user' AND (m.content LIKE 'Cronjob Response:%' OR m.content LIKE '%[POCKET_PAGE:%'))) ORDER BY m.id ASC LIMIT 20;`
          );
        } catch {
          // Do not advance lastMtimeMs on transient SQLite errors so the next poll retries
          continue;
        }
        let hasMoreRows = rows.length >= 20;
        if (rows.length > 0) {
          let maxId = state.lastSeenId;
          const candidates: WatchedDbMessageRow[] = [];
          for (const row of rows) {
            const rowId = Number(row.id || 0);
            if (rowId > maxId) maxId = rowId;
            if (!isNonNotifiableAssistantMessage(row)) {
              candidates.push(row);
            }
          }
          state.lastSeenId = maxId;

          if (
            candidates.length > 0 &&
            hasActivePushSubscriptions() &&
            !isClientCurrentlyForeground() &&
            getPushBlockReason(target.profileName) === null &&
            !wasBotPushedRecently(target.profileName, 20_000)
          ) {
            const latest = candidates[candidates.length - 1];
            const preview = formatPushPreview(latest.content || "");
            const targetSession = (latest.session_id || "").trim();
            const deepLinkUrl = targetSession
              ? `/?bot=${encodeURIComponent(target.profileName)}&session=${encodeURIComponent(targetSession)}`
              : `/?bot=${encodeURIComponent(target.profileName)}`;
            const stats = await dispatch({
              title: target.displayName,
              body: preview,
              bot: target.profileName,
              tag: `hermes-bot-${target.profileName}`,
              url: deepLinkUrl,
            });
            if (stats.sent > 0) {
              recordBotPushSent(target.profileName);
              pushedCount += 1;
              console.log(
                `[hermes-pocket] Push watcher dispatched notification for ${target.profileName} (sent=${stats.sent})`
              );
            }
          } else if (candidates.length > 0 && isClientCurrentlyForeground() && getPushBlockReason(target.profileName) === null) {
            console.log(`[hermes-pocket] Push watcher: no push for ${target.profileName}, the app is open on the phone`);
          }
        }

        // Also check hosted group room events on the authority DB ("default")
        if (target.profileName === "default") {
          const safeRoomRowId = Math.max(0, Math.floor(state.lastSeenRoomRowId));
          let roomRows: WatchedRoomEventRow[] = [];
          try {
            roomRows = await queryRoomEvents(
              target.dbPath,
              `SELECT e.rowid AS rowid, e.room_id AS room_id, r.name AS room_name, e.kind AS kind, e.actor_json AS actor_json, e.payload_json AS payload_json FROM hosted_room_events e LEFT JOIN hosted_rooms r ON r.room_id = e.room_id WHERE e.rowid > ${safeRoomRowId} ORDER BY e.rowid ASC LIMIT 20;`
            );
          } catch (roomErr) {
            const errText = roomErr instanceof Error ? roomErr.message : String(roomErr);
            // Retry on transient SQLite locks; ignore when table does not exist
            if (!/no such table/i.test(errText)) {
              hasMoreRows = true;
            }
            roomRows = [];
          }
          if (roomRows.length >= 20) hasMoreRows = true;
          if (roomRows.length > 0) {
            let maxRoomRow = state.lastSeenRoomRowId;
            const latestByRoom = new Map<string, NonNullable<ReturnType<typeof extractGroupEventNotification>>>();
            for (const rRow of roomRows) {
              const rid = Number(rRow.rowid || 0);
              if (rid > maxRoomRow) maxRoomRow = rid;
              const extracted = extractGroupEventNotification(rRow);
              if (extracted) latestByRoom.set(extracted.roomId, extracted);
            }
            state.lastSeenRoomRowId = maxRoomRow;

            for (const notif of latestByRoom.values()) {
              if (
                hasActivePushSubscriptions() &&
                !isClientCurrentlyForeground() &&
                !wasBotPushedRecently(`group:${notif.roomId}`, 10_000)
              ) {
                const stats = await dispatch({
                  title: notif.roomName,
                  body: `${notif.senderLabel}: ${notif.preview}`,
                  tag: `hermes-group-${notif.roomId}`,
                  url: `/?tab=groups&room=${encodeURIComponent(notif.roomId)}`,
                });
                if (stats.sent > 0) {
                  recordBotPushSent(`group:${notif.roomId}`);
                  pushedCount += 1;
                  console.log(
                    `[hermes-pocket] Push watcher dispatched group notification for ${notif.roomId} (sent=${stats.sent})`
                  );
                }
              }
            }
          }
        }

        // Only advance lastFingerprint once all pending batches (< 20 rows) have been processed
        if (!hasMoreRows) {
          state.lastFingerprint = fingerprint;
        }
      }
    } catch (err) {
      console.error(
        "[hermes-pocket] Push watcher poll error:",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      running = false;
    }

    return pushedCount;
  };

  // Seed baselines immediately on startup, then poll on interval
  void pollOnce();
  const timer = setInterval(() => {
    void pollOnce();
  }, pollIntervalMs);
  timer.unref?.();

  return {
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
    pollOnce,
  };
}
