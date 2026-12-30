import type { HermesChatMessage } from "../../shared/types";
import { handoffSignature } from "./handoffStatus";
import { isContextCompactionMessage, isInternalBotNoiseMessage } from "./unreadStore";

/** True when a stored message actually renders as a visible bubble (skips tool rows, [SILENT], internal cron noise). */
export function isVisibleHistoryMessage(m: HermesChatMessage): boolean {
  if (m.role === "tool") return false;
  if (m.streaming || m.error) return true;
  if (m.handoffs?.length || m.attachments?.length) return true;
  const trimmed = (m.content || "").trim();
  if (!trimmed) return false;
  if (m.role === "assistant" && /^(?:\[SILENT\]|\[?NO_REPLY\]?)$/i.test(trimmed)) return false;
  if (m.display_kind === "internal_notification") return false;
  if (isContextCompactionMessage(trimmed)) return false;
  if (isInternalBotNoiseMessage(m) && !/\[(?:POCKET_PAGE|PACKAGE_CARD):/i.test(trimmed)) return false;
  return true;
}

/**
 * Streaming replaces the last message but keeps previous immutable rows. Reuse
 * their visibility decisions without keeping a session or its text alive.
 */
export function createHistoryWindow() {
  const visibility = new WeakMap<HermesChatMessage, boolean>();
  return (messages: readonly HermesChatMessage[], limit: number) => {
    let count = 0;
    let renderFrom = 0;
    for (let i = messages.length - 1; i >= 0; i--) {
      const row = messages[i];
      let visible = visibility.get(row);
      if (visible === undefined) {
        visible = isVisibleHistoryMessage(row);
        if (!row.streaming) visibility.set(row, visible);
      }
      if (visible && ++count === limit) renderFrom = i;
    }
    return { renderFrom, hiddenOlderCount: Math.max(0, count - limit) };
  };
}

/**
 * The last chat shown per bot, kept on the device so reopening a chat shows it at once while the fresh history
 * loads in the background (which takes about a second: session list, main chat, then the messages).
 * Only the newest messages are kept, long texts are shortened, private bots are never stored, and logging out
 * empties it.
 */

const PREFIX = "hp.chatcache.v1.";
const MAX_MESSAGES = 30;
const MAX_CHARS = 4000;
const MAX_BOTS = 12;

export interface CachedChat {
  sessionId: string;
  title: string;
  messages: HermesChatMessage[];
  savedAt: number;
}

function key(profile: string): string {
  return `${PREFIX}${profile}`;
}

export function loadCachedChat(profile: string): CachedChat | null {
  try {
    const raw = localStorage.getItem(key(profile));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedChat>;
    if (typeof parsed.sessionId !== "string" || !Array.isArray(parsed.messages)) return null;
    return {
      sessionId: parsed.sessionId,
      title: typeof parsed.title === "string" ? parsed.title : "",
      messages: parsed.messages.filter((m) => m && typeof m === "object" && typeof m.content === "string"),
      savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : 0,
    };
  } catch {
    return null;
  }
}

/** Trims a chat down to what is worth showing at once. */
export function compactForCache(messages: HermesChatMessage[]): HermesChatMessage[] {
  const newest: HermesChatMessage[] = [];
  let shown = 0;
  for (let i = messages.length - 1; i >= 0 && shown < MAX_MESSAGES; i--) {
    const m = messages[i];
    if (m.streaming) continue;
    if ((m.role === "user" || m.role === "assistant" || m.role === "system") && isVisibleHistoryMessage(m)) {
      newest.push(m);
      shown++;
    } else if (m.delivery_ack || m.delivery_outcomes?.length) {
      // Hand-off status rows: keep ids and status only, never their text, so cards open settled.
      newest.push({
        id: m.id,
        ...(m.row_id !== undefined ? { row_id: m.row_id } : {}),
        role: "tool",
        content: "",
        ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
        ...(m.delivery_ack ? { delivery_ack: m.delivery_ack } : {}),
        ...(m.delivery_outcomes?.length ? { delivery_outcomes: m.delivery_outcomes } : {}),
      });
    }
  }
  return newest.reverse().map((m) => {
      if (m.role === "tool") return m;
      let content = m.content;
      if (content.length > MAX_CHARS) {
        const trailingTags = content
          .slice(MAX_CHARS)
          .match(/\[(?:POCKET_PAGE|PACKAGE_CARD|DEAL_CARD|SUMMARY|CHECKLIST):[^\]]+\]/gi);
        content = trailingTags?.length
          ? `${content.slice(0, MAX_CHARS)}…\n${trailingTags.join("\n")}`
          : `${content.slice(0, MAX_CHARS)}…`;
      }
      const out: HermesChatMessage = content !== m.content ? { ...m, content } : { ...m };
      delete out.reasoning;
      // local previews (blob:/data:) of just-sent pictures are gone after a reload or too big to keep
      if (out.attachments) out.attachments = out.attachments.map((a) => (a.previewUrl && !/^https?:|^\//.test(a.previewUrl) ? { ...a, previewUrl: undefined } : a));
      return out;
    });
}

function cachedProfiles(): { profile: string; savedAt: number }[] {
  const out: { profile: string; savedAt: number }[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k?.startsWith(PREFIX)) continue;
    const profile = k.slice(PREFIX.length);
    out.push({ profile, savedAt: loadCachedChat(profile)?.savedAt ?? 0 });
  }
  return out.sort((a, b) => a.savedAt - b.savedAt);
}

export function saveCachedChat(profile: string, sessionId: string, title: string, messages: HermesChatMessage[], now = Date.now()): void {
  const entry: CachedChat = { sessionId, title, messages: compactForCache(messages), savedAt: now };
  const write = () => localStorage.setItem(key(profile), JSON.stringify(entry));
  try {
    write();
  } catch {
    // storage full: drop the oldest other bots and try once more
    try {
      for (const { profile: p } of cachedProfiles()) if (p !== profile) localStorage.removeItem(key(p));
      write();
    } catch {
      // give up quietly; the chat simply loads as before
    }
    return;
  }
  try {
    const all = cachedProfiles();
    for (const { profile: p } of all.slice(0, Math.max(0, all.length - MAX_BOTS))) localStorage.removeItem(key(p));
  } catch {
    // ignore
  }
}

export function forgetCachedChat(profile: string): void {
  try {
    localStorage.removeItem(key(profile));
  } catch {
    // ignore
  }
}

export function clearChatCache(): void {
  try {
    for (const { profile } of cachedProfiles()) localStorage.removeItem(key(profile));
  } catch {
    // ignore
  }
}

/**
 * Returns true when two message arrays would render identically, so replacing
 * cached messages with freshly fetched ones can skip a redundant re-render
 * (and avoid interrupting an active scroll).
 */
export function areMessageListsEquivalent(
  a: HermesChatMessage[],
  b: HermesChatMessage[]
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ma = a[i];
    const mb = b[i];
    if (
      ma.role !== mb.role ||
      ma.content !== mb.content ||
      Boolean(ma.streaming) !== Boolean(mb.streaming) ||
      (ma.error || "") !== (mb.error || "") ||
      (ma.attachments?.length ?? 0) !== (mb.attachments?.length ?? 0) ||
      handoffSignature(ma) !== handoffSignature(mb) ||
      Boolean(ma.answered_silently) !== Boolean(mb.answered_silently) ||
      (typeof mb.id === "number" && ma.id !== mb.id) ||
      (typeof mb.row_id === "number" && ma.row_id !== mb.row_id)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Computes React list keys that stay identical when cached messages (including
 * truncated >4000-char messages and empty-text HandoffCards) are replaced by
 * WebSocket (`m-i`) or REST (`row_id`) messages and when older messages are
 * prepended at the top — preventing full DOM remounts/twitches.
 */
export function computeStableMessageKeys(messages: HermesChatMessage[]): string[] {
  const keys = new Array<string>(messages.length);
  const seenFromEnd = new Map<string, number>();
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.streaming) {
      keys[i] = `stream:${String(m.id ?? i)}`;
      continue;
    }
    const content = m.content || "";
    const handoffSig = m.handoffs?.length
      ? m.handoffs.map((h) => `${(h.targets || []).join(",")}:${(h.message || "").slice(0, 32)}`).join("|")
      : "";
    const base = `${m.role}:${content.slice(0, 80)}:${handoffSig}`;
    const count = seenFromEnd.get(base) ?? 0;
    seenFromEnd.set(base, count + 1);
    keys[i] = `${base}#${count}`;
  }
  return keys;
}
