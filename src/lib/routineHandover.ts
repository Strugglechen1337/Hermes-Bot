import type { HermesChatMessage } from "../../shared/types";
import { toTimestampMs } from "./format";
import { extractPocketPages } from "./secretDetection";

/**
 * Hermes hands a routine's result to the bot as a turn of its own (`[Cronjob "<Name>" output — …]`); the bot
 * then writes the actual chat message. The raw text must not flash up in between.
 */
export const HANDOVER_REPLY_WAIT_MS = 5 * 60_000;

const HANDOVER_RE = /^\[Cronjob\s+"[^"]+"\s+output\b/i;
const SILENT_RE = /^(?:\[SILENT\]|\[?NO_REPLY\]?)$/i;

export function isSilentReply(text: string): boolean {
  return SILENT_RE.test(text.trim());
}

export function isRoutineHandover(msg: Pick<HermesChatMessage, "role" | "content" | "streaming">): boolean {
  return msg.role === "user" && !msg.streaming && HANDOVER_RE.test(msg.content.trim());
}

/**
 * True when the handover at `index` stays out of the chat: the bot is still working on it, has answered it, or
 * chose to stay silent. It is shown only when it holds a page the answer left out, or no answer came in time.
 */
export function isRoutineHandoverHidden(
  messages: readonly HermesChatMessage[],
  index: number,
  nowMs = Date.now(),
  pagesOf: (text: string) => readonly unknown[] = extractPocketPages
): boolean {
  if (messages[index].answered_silently) return true;
  let reply: HermesChatMessage | undefined;
  let answeredByNextTurn = false;
  for (let k = index + 1; k < messages.length; k += 1) {
    const cand = messages[k];
    if (cand.role === "user") {
      answeredByNextTurn = true;
      break;
    }
    if (cand.role === "assistant" && (cand.streaming || cand.error || cand.content.trim())) {
      reply = cand;
      break;
    }
  }
  if (reply?.streaming) return true;
  if (reply?.error) return false;
  if (!reply) {
    if (answeredByNextTurn) return false;
    const sentAt = toTimestampMs(messages[index].timestamp);
    return sentAt === null || nowMs - sentAt < HANDOVER_REPLY_WAIT_MS;
  }
  const text = reply.content.trim();
  if (SILENT_RE.test(text)) return true;
  return !(pagesOf(messages[index].content).length > 0 && pagesOf(text).length === 0);
}

/** While an answer streams in: leaves out a card tag that is not closed yet and a beginning `[SILENT]`. */
export function hideUnfinishedTags(text: string): string {
  const trimmed = text.trim();
  if (SILENT_RE.test(trimmed) || (trimmed.length > 1 && "NO_REPLY".startsWith(trimmed))) return "";
  return text.replace(/\[(?:[A-Z][A-Z_]*(?::[^\]]*)?)?$/, "");
}
