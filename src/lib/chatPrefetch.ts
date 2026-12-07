import type { HermesChatMessage } from "../../shared/types";
import { fetchBotChatId, fetchSessionMessages } from "./hermesApi";

interface PrefetchEntry {
  profile: string;
  sessionId: string | null;
  startedAt: number;
  promise: Promise<{ sessionId: string; messages: HermesChatMessage[] } | null>;
}

const PREFETCH_TTL_MS = 15_000;
const MAX_ENTRIES = 8;

const entries = new Map<string, PrefetchEntry>();

function pruneStale(now = Date.now()): void {
  for (const [key, entry] of entries.entries()) {
    if (now - entry.startedAt > PREFETCH_TTL_MS) {
      entries.delete(key);
    }
  }
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
    else break;
  }
}

/**
 * Starts loading a bot's newest messages as early as `pointerdown` / `touchstart`
 * so opening the chat feels near-instant. Duplicate calls within the TTL reuse
 * the same in-flight promise.
 */
export function prefetchBotChat(
  profile: string,
  canonicalTitle = "Bot Chat",
  knownSessionId?: string | null,
  deps?: {
    fetchId?: typeof fetchBotChatId;
    fetchMessages?: typeof fetchSessionMessages;
    now?: () => number;
  }
): Promise<{ sessionId: string; messages: HermesChatMessage[] } | null> {
  const clean = profile.trim();
  if (!clean) return Promise.resolve(null);
  const now = (deps?.now ?? Date.now)();
  pruneStale(now);

  const existing = entries.get(clean);
  if (
    existing &&
    now - existing.startedAt <= PREFETCH_TTL_MS &&
    (!knownSessionId || !existing.sessionId || existing.sessionId === knownSessionId)
  ) {
    return existing.promise;
  }

  const getId = deps?.fetchId ?? fetchBotChatId;
  const getMessages = deps?.fetchMessages ?? fetchSessionMessages;

  const entry: PrefetchEntry = {
    profile: clean,
    sessionId: knownSessionId || null,
    startedAt: now,
    promise: Promise.resolve(null),
  };

  entry.promise = (async () => {
    try {
      const sid = knownSessionId || (await getId(clean, canonicalTitle).catch(() => null));
      if (!sid) return null;
      if (entries.get(clean) === entry) entry.sessionId = sid;
      const messages = await getMessages(sid, clean, 180);
      return { sessionId: sid, messages };
    } catch {
      return null;
    }
  })();

  entries.set(clean, entry);

  return entry.promise;
}

/**
 * Consumes a fresh in-flight or resolved prefetch for `profile` + `sessionId`.
 * Returns null if no matching prefetch exists or it is older than PREFETCH_TTL_MS.
 */
export function consumePrefetchedChat(
  profile: string,
  sessionId: string,
  now = Date.now()
): Promise<HermesChatMessage[] | null> | null {
  const clean = profile.trim();
  const entry = entries.get(clean);
  if (!entry) return null;
  if (now - entry.startedAt > PREFETCH_TTL_MS) {
    entries.delete(clean);
    return null;
  }
  if (entry.sessionId && entry.sessionId !== sessionId) return null;
  entries.delete(clean);
  return entry.promise.then((res) => (res && res.sessionId === sessionId ? res.messages : null));
}

export function clearPrefetchedChats(): void {
  entries.clear();
}
