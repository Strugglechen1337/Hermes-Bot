import type { HermesChatMessage } from "../../shared/types";
import { startAnswer, streamingIndex } from "./liveTurn";

export interface PendingDeltas {
  text: string;
  reasoning: string;
}

/**
 * Appends buffered answer and reasoning text to the streaming assistant message, or starts one.
 * Same result as applying every chunk on its own, in one state update.
 */
export function applyStreamDeltas(
  prev: HermesChatMessage[],
  d: PendingDeltas,
  submissionId?: string | null,
  now = Date.now()
): HermesChatMessage[] {
  if (!d.text && !d.reasoning) return prev;
  // The answer being written is not always the last message: another one may have been sent meanwhile.
  const next = [...startAnswer(prev, submissionId, now)];
  const idx = streamingIndex(next);
  const live = next[idx];
  next[idx] = {
    ...live,
    ...(d.text ? { content: live.content + d.text } : {}),
    ...(d.reasoning ? { reasoning: (live.reasoning || "") + d.reasoning } : {}),
  };
  return next;
}

/** Collects chunks and hands them over at most every `delayMs` (a timer, so it also runs in a background tab). */
export function createDeltaBatcher(flush: (d: PendingDeltas, sessionId: string | null) => void, delayMs = 32) {
  let pending: PendingDeltas = { text: "", reasoning: "" };
  let sid: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const run = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!pending.text && !pending.reasoning) return;
    const d = pending;
    pending = { text: "", reasoning: "" };
    flush(d, sid);
  };
  return {
    push(kind: "text" | "reasoning", chunk: string, sessionId: string | null) {
      if (!chunk) return;
      // Chunks of another session never mix: hand over what is buffered first.
      if (sid !== sessionId && (pending.text || pending.reasoning)) run();
      sid = sessionId;
      pending = { ...pending, [kind]: pending[kind] + chunk };
      if (!timer) timer = setTimeout(run, delayMs);
    },
    /** Hand over now (before any other event, so order stays the same). */
    flush: run,
    /** Drop what is buffered (chat closed or switched). */
    clear() {
      if (timer) clearTimeout(timer);
      timer = null;
      pending = { text: "", reasoning: "" };
    },
  };
}
