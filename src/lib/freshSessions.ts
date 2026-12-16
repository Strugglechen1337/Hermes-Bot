import type { HermesProfile } from "../../shared/types";
import { BOT_CHAT_TITLE, pickPreferredBotSession } from "./botCollaboration";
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
  const current =
    sessions.find((s) => (s.title || "").trim() === canonicalTitle) ?? pickPreferredBotSession(sessions, canonicalTitle);
  const archived = archiveTitle();
  if (current && (current.title || "").trim() === canonicalTitle) {
    await Promise.all([
      renameSession(current.id, archived, profileName).catch(() => null),
      hermesWs
        .call("session.title", { session_id: current.id, profile: profileName, title: archived })
        .catch(() => null),
    ]);
  }
  let created = await hermesWs.call<{ session_id: string }>("session.create", {
    profile: profileName,
    request_id: randomClientId("fresh-all"),
    source: "gui",
    title: canonicalTitle,
  });
  if (current && created.session_id === current.id) {
    created = await hermesWs.call<{ session_id: string }>("session.create", {
      profile: profileName,
      request_id: randomClientId("fresh-all2"),
      source: "gui",
    });
  }
  if (!created?.session_id || (current && created.session_id === current.id)) {
    throw new Error("Neue Session wurde nicht angelegt.");
  }
  // Explicitly persist the canonical title in Hermes 1.0 (session.create may leave title=NULL
  // until renamed, which would cause queryCanonicalId to skip the empty session and reopen the old chat).
  await Promise.all([
    renameSession(created.session_id, canonicalTitle, profileName).catch(() => null),
    hermesWs
      .call("session.title", { session_id: created.session_id, profile: profileName, title: canonicalTitle })
      .catch(() => null),
  ]);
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
