import type { HermesChatMessage } from "../../shared/types";

export type ChatQuickFilter = "all" | "links" | "media" | "pinned";

export interface PinnedChatMessage {
  msgKey: string;
  excerpt: string;
  author: string;
  pinnedAt: number;
}

export interface QueuedOfflineMessage {
  id: string;
  text: string;
  createdAt: number;
  session?: string;
  attempts?: number;
  retryAt?: number;
  paused?: boolean;
  unconfirmed?: boolean;
  taskId?:string;
}

const PIN_PREFIX = "hp.pins.v1.";
const QUEUE_PREFIX = "hp.outbox.v1.";
const MAX_PINS_PER_SESSION = 10;


function pinStorageKey(profile: string, sessionId: string): string {
  return `${PIN_PREFIX}${profile}:${sessionId}`;
}

export function queueStorageKey(profile: string): string {
  return `${QUEUE_PREFIX}${profile}`;
}

export function loadPinnedMessages(
  profile: string,
  sessionId: string | null,
  isPrivate = false
): PinnedChatMessage[] {
  if (isPrivate || !profile || !sessionId || typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(pinStorageKey(profile, sessionId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PinnedChatMessage =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof item.msgKey === "string" &&
        typeof item.excerpt === "string" &&
        typeof item.author === "string" &&
        typeof item.pinnedAt === "number"
    );
  } catch {
    return [];
  }
}

export function savePinnedMessages(
  profile: string,
  sessionId: string | null,
  pins: PinnedChatMessage[],
  isPrivate = false
): void {
  if (isPrivate || !profile || !sessionId || typeof localStorage === "undefined") return;
  try {
    if (pins.length === 0) {
      localStorage.removeItem(pinStorageKey(profile, sessionId));
    } else {
      localStorage.setItem(
        pinStorageKey(profile, sessionId),
        JSON.stringify(pins.slice(-MAX_PINS_PER_SESSION))
      );
    }
  } catch {
    // ignore quota errors
  }
}

export function togglePinnedMessageList(
  current: PinnedChatMessage[],
  item: Omit<PinnedChatMessage, "pinnedAt">,
  now = Date.now()
): PinnedChatMessage[] {
  const exists = current.some((p) => p.msgKey === item.msgKey);
  if (exists) {
    return current.filter((p) => p.msgKey !== item.msgKey);
  }
  const cleanExcerpt = item.excerpt.replace(/\s+/g, " ").trim().slice(0, 140) || "Angepinnte Nachricht";
  return [...current, { ...item, excerpt: cleanExcerpt, pinnedAt: now }].slice(-MAX_PINS_PER_SESSION);
}

/** Pins stored under a message id (before v4.60.2) get the key the chat looks them up by. Same list when nothing changes. */
export function migratePinKeys(
  pins: PinnedChatMessage[],
  messages: readonly { id?: string | number }[],
  stableKeys: readonly string[]
): PinnedChatMessage[] {
  if (pins.length === 0) return pins;
  const known = new Set(stableKeys);
  let changed = false;
  const next = pins.map((pin) => {
    if (known.has(pin.msgKey)) return pin;
    const idx = messages.findIndex((m) => m.id !== undefined && String(m.id) === pin.msgKey);
    if (idx < 0 || !stableKeys[idx]) return pin;
    changed = true;
    return { ...pin, msgKey: stableKeys[idx] };
  });
  return changed ? next : pins;
}

export function loadOfflineQueue(profile: string, isPrivate = false): QueuedOfflineMessage[] {
  if (isPrivate || !profile || typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(queueStorageKey(profile));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is QueuedOfflineMessage =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        typeof item.text === "string" &&
        item.text.trim().length > 0 &&
        typeof item.createdAt === "number"
    );
  } catch {
    return [];
  }
}

export function saveOfflineQueue(
  profile: string,
  items: QueuedOfflineMessage[],
  isPrivate = false
): boolean {
  if (isPrivate || !profile || typeof localStorage === "undefined") return false;
  try {
    if (items.length === 0) {
      localStorage.removeItem(queueStorageKey(profile));
    } else {
      localStorage.setItem(
        queueStorageKey(profile),
        JSON.stringify(items)
      );
    }
    return true;
  } catch {
    return false;
  }
}

const LINK_RE = /https?:\/\/[^\s)<>]+|\[[^\]]+\]\(https?:\/\/[^)]+\)/i;
const MEDIA_RE =
  /`?MEDIA:\s*\/[^\s`<>()[\]"']+`?|!\[[^\]]*\]\([^)]+\)|\[POCKET_PAGE:|\.(?:png|jpe?g|webp|gif|mp3|m4a|wav|ogg|mp4|mov|pdf)(?:\?[^\s)]*)?(?:[\s)"']|$)/i;

export function matchesChatQuickFilter(
  msg: Pick<HermesChatMessage, "content" | "attachments">,
  filter: ChatQuickFilter,
  pinnedKeySet: ReadonlySet<string>,
  stableKey: string
): boolean {
  if (filter === "all") return true;
  if (filter === "pinned") return pinnedKeySet.has(stableKey);
  const content = msg.content || "";
  if (filter === "links") return LINK_RE.test(content);
  if (filter === "media") {
    return Boolean(msg.attachments && msg.attachments.length > 0) || MEDIA_RE.test(content);
  }
  return true;
}

export function isTransientNetworkError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
  return (
    msg.includes("keine aktive verbindung") ||
    msg.includes("gateway-verbindung unterbrochen") ||
    msg.includes("verbindung getrennt") ||
    msg.includes("zeitüberschreitung") ||
    msg.includes("failed to fetch") ||
    msg.includes("network") ||
    msg.includes("offline")
  );
}
