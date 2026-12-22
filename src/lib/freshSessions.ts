import type { HermesProfile } from "../../shared/types";
import { BOT_CHAT_TITLE } from "./botCollaboration";
import { forgetCachedChat } from "./chatCache";
import { clearPrefetchedChats } from "./chatPrefetch";
import { randomClientId } from "./format";
import { fetchBotActivity, fetchSessions, renameSession } from "./hermesApi";
import { hermesWs } from "./hermesWs";
import { PRIVATE_CHAT_TITLE } from "./privateVault";

export interface FreshSessionResult {
  started: string[];
  skippedBusy: string[];
  failed: string[];
}

function archiveTitle(): string {
  const stamp = new Date().toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `Chat ${stamp}`;
}

/**
 * Starts a new chat for one bot: the current chat is renamed (history stays), then a fresh
 * canonical chat is created. A new session reads the bot's current model/provider settings,
 * while a running session keeps the model it started with.
 */
export async function startFreshSession(profileName: string, isPrivate: boolean): Promise<void> {
  const canonicalTitle = isPrivate ? PRIVATE_CHAT_TITLE : BOT_CHAT_TITLE;
  const sessions = await fetchSessions(profileName, 30, { excludeBackground: true });
  const existingIds = new Set(sessions.map((s) => s.id));
  const archived = archiveTitle();
  // Rename every existing session carrying the canonical title so Hermes never reuses an old chat.
  const toArchive = sessions.filter((s) => (s.title || "").trim() === canonicalTitle);
  for (const old of toArchive) {
    await Promise.all([
      renameSession(old.id, archived, profileName).catch(() => null),
      hermesWs
        .call("session.title", { session_id: old.id, profile: profileName, title: archived })
        .catch(() => null),
    ]);
  }
  // Always create WITHOUT `title` first: in Hermes 1.0, passing `title: "Bot Chat"` triggers
  // resolve_titled_session which can silently return an old session instead of creating a new one.
  const created = await hermesWs.call<{ session_id: string }>("session.create", {
    profile: profileName,
    request_id: randomClientId("fresh-all"),
    source: "gui",
  });
  if (!created?.session_id || existingIds.has(created.session_id)) {
    throw new Error("Neue Session wurde nicht angelegt.");
  }
  // Atomically rotate the canonical title in Hermes SQLite via BFF (so crons deliver into the new chat)
  // and also notify Hermes WS/REST in parallel so in-memory caches stay in sync.
  const named = await Promise.all([
    fetch("/api/pocket/bot-chat", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        profile: profileName,
        sessionId: created.session_id,
        title: canonicalTitle,
        archiveTitle: archived,
      }),
    }).then((res) => res.ok, () => false),
    renameSession(created.session_id, canonicalTitle, profileName).then(() => true, () => false),
    hermesWs
      .call("session.title", { session_id: created.session_id, profile: profileName, title: canonicalTitle })
      .then(() => true, () => false),
  ]);
  if (!named.some(Boolean)) throw new Error("Der neue Chat konnte nicht zum Hauptchat gemacht werden.");
  forgetCachedChat(profileName);
  clearPrefetchedChats();
}

/** Starts a new chat for every bot that is not working right now. */
export async function startFreshSessionsForAll(
  profiles: HermesProfile[],
  isPrivate: (profile: HermesProfile) => boolean
): Promise<FreshSessionResult> {
  const result: FreshSessionResult = { started: [], skippedBusy: [], failed: [] };
  const activity = await fetchBotActivity(profiles.map((p) => p.name)).catch(() => ({}));
  for (const profile of profiles) {
    const label = profile.display_name || profile.name;
    if ((activity as Record<string, { working?: boolean }>)[profile.name]?.working) {
      result.skippedBusy.push(label);
      continue;
    }
    try {
      await startFreshSession(profile.name, isPrivate(profile));
      result.started.push(label);
    } catch {
      result.failed.push(label);
    }
  }
  return result;
}
