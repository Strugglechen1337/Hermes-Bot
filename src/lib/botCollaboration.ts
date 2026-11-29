import type { HermesProfile, HermesSessionSummary } from "../../shared/types";
import { getBotVisual } from "./botTheme";
import { toTimestampMs } from "./format";

/**
 * Exact canonical session title gated by Hermes `tools/bot_mode_probe.py`
 * and `tools/bot_mode_dm.py` to inject the live teammate roster and the
 * `message_agent` bot-to-bot tool automatically.
 */
export const BOT_CHAT_TITLE = "Bot Chat";

/**
 * Computes the canonical @handle matching Hermes `bot_mode_probe._handle`:
 * `default` answers to `@hermes` unless a real `profiles/hermes` exists.
 */
export function getBotHandle(profileName: string, allProfileNames: string[]): string {
  if (profileName === "default" && !allProfileNames.includes("hermes")) {
    return "hermes";
  }
  return profileName;
}

/**
 * Derives a clean, natural call name (without @ or role suffix) for Hermes
 * `ui_meta["hermes-bots"].title` so bots recognize natural names like "Clara",
 * "Anna", "Nina", or "Mika" in plain sentences without needing "@clara-it".
 */
export function deriveShortBotCallName(rawName: string): string {
  const cleaned = rawName.trim();
  if (!cleaned) return "";
  if (cleaned.toLowerCase() === "default") return "Hermes";
  // Split on hyphen/underscore/whitespace: "Clara-it" -> "Clara", "Anna Coding" -> "Anna"
  const firstToken = cleaned.split(/[-_\s]+/).filter(Boolean)[0] || cleaned;
  return firstToken.charAt(0).toUpperCase() + firstToken.slice(1);
}

export interface HermesGroupMemberInput {
  member_id: string;
  profile: string;
  handle: string;
  display_name: string;
  target: { kind: "local"; profile: string };
}

/**
 * Builds the exact `groups.create` `members` payload required by Hermes
 * `gateway/hosted_room_discussion.py::_validate_member`.
 */
export function buildGroupMembersPayload(
  selectedProfiles: string[],
  allProfiles: HermesProfile[]
): HermesGroupMemberInput[] {
  const allNames = allProfiles.map((p) => p.name);
  return selectedProfiles.map((name) => {
    const profile = allProfiles.find((p) => p.name === name);
    const visual = profile ? getBotVisual(profile) : null;
    const handle = getBotHandle(name, allNames);
    return {
      member_id: handle,
      profile: name,
      handle,
      display_name: visual?.label || name,
      target: { kind: "local", profile: name },
    };
  });
}

/** Sources of real conversations the user has with a bot (app, Hermes CLI/desktop/TUI). */
const INTERACTIVE_SOURCES = new Set(["", "gui", "local", "cli", "desktop", "tui"]);

function isBackgroundSession(session: HermesSessionSummary): boolean {
  const src = (session.source || "").toLowerCase();
  // Anything that is not a known conversation source (routines, helper agents, bridges,
  // one-off maintenance jobs) must never replace the user's chat history.
  if (!INTERACTIVE_SOURCES.has(src)) return true;
  const title = (session.title || "").trim().toLowerCase();
  if (title.startsWith("subagent:")) return true;
  return false;
}

function lastActiveMs(s: HermesSessionSummary): number {
  return toTimestampMs(s.last_active) ?? toTimestampMs(s.started_at) ?? 0;
}

/**
 * Selects THE chat of a bot, the same one for the chat view, the unread badge and pushes:
 * 1. The bot's canonical chat ("Bot Chat" / "Privater Chat", newest if several). Hermes delivers
 *    teammate messages and routine results into it, and "new chat" re-creates it.
 * 2. Otherwise the newest real conversation that has messages (an empty, just-created session
 *    never hides the history).
 * 3. Otherwise the newest conversation.
 * Routine, helper and unknown-source sessions are never picked.
 */
export function pickPreferredBotSession(
  sessions: HermesSessionSummary[],
  canonicalTitle: string = BOT_CHAT_TITLE
): HermesSessionSummary | null {
  const interactive = sessions.filter((s) => !isBackgroundSession(s));
  if (interactive.length === 0) return null;
  const newestFirst = (a: HermesSessionSummary, b: HermesSessionSummary) => lastActiveMs(b) - lastActiveMs(a);

  const canonical = interactive.filter((s) => (s.title || "").trim() === canonicalTitle).sort(newestFirst);
  if (canonical.length > 0) return canonical[0];

  const withMessages = interactive.filter((s) => s.message_count === undefined || s.message_count > 0);
  return [...(withMessages.length > 0 ? withMessages : interactive)].sort(newestFirst)[0] || null;
}
