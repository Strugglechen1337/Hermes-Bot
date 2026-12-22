import type { HermesChatMessage } from "../../shared/types";

/**
 * What the chat shows while a turn runs, next to what is already stored: messages just sent, the answer being
 * written, and text the bot wrote before using a tool. Hermes stores the id of a send with the message, so
 * both sides are matched by id, not by guessing from the text.
 */

/** A message just sent stays visible this long although the stored chat does not show it yet. */
const UNSAVED_GRACE_MS = 60_000;
/** An answer that just finished: a refresh asked for a moment earlier may not contain it yet. */
const SETTLED_GRACE_MS = 20_000;

/** The ids of the sends a stored user message came from (Hermes may join several queued ones into one). */
export function storedSubmissionIds(displayMetadata: unknown): string[] {
  let meta = displayMetadata;
  if (typeof meta === "string") {
    try {
      meta = JSON.parse(meta);
    } catch {
      return [];
    }
  }
  if (!meta || typeof meta !== "object") return [];
  const { submission_id: one, submission_ids: many } = meta as { submission_id?: unknown; submission_ids?: unknown };
  const ids = [...(Array.isArray(many) ? many : []), one].filter((v): v is string => typeof v === "string" && v !== "");
  return [...new Set(ids)];
}

export function streamingIndex(messages: HermesChatMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "assistant" && messages[i].streaming) return i;
  }
  return -1;
}

/** Where the answer to a send belongs: below its message, above anything sent after it. */
function answerSlot(messages: HermesChatMessage[], submissionId?: string | null): number {
  if (!submissionId) return messages.length;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (!messages[i].submission_ids?.includes(submissionId)) continue;
    let slot = i + 1;
    while (slot < messages.length && messages[slot].role !== "user") slot++;
    return slot;
  }
  return messages.length;
}

function insertAt(messages: HermesChatMessage[], index: number, message: HermesChatMessage): HermesChatMessage[] {
  return [...messages.slice(0, index), message, ...messages.slice(index)];
}

/** Missed events are applied all at once, so the time alone does not tell two bubbles apart. */
function freshKey(messages: HermesChatMessage[], base: string): string {
  let key = base;
  for (let n = 2; messages.some((m) => m.ui_key === key); n++) key = `${base}-${n}`;
  return key;
}

/** An empty answer bubble for a turn that begins (none if one is already being written). */
export function startAnswer(messages: HermesChatMessage[], submissionId?: string | null, now = Date.now()): HermesChatMessage[] {
  if (streamingIndex(messages) >= 0) return messages;
  const id = freshKey(messages, `stream-${now}`);
  return insertAt(messages, answerSlot(messages, submissionId), {
    id, ui_key: id, role: "assistant", content: "", reasoning: "", streaming: true, timestamp: now,
  });
}

/**
 * The bot finished a piece of text and goes on to use a tool: that piece becomes a message of its own, as in the
 * stored chat. Before, the next text was glued to it and everything jumped when the turn ended.
 */
export function sealSegment(
  messages: HermesChatMessage[],
  segment: { text: string; submissionId?: string | null },
  now = Date.now()
): HermesChatMessage[] {
  const idx = streamingIndex(messages);
  if (idx >= 0) {
    const content = segment.text.trim() ? segment.text : messages[idx].content;
    if (!content.trim()) return messages;
    const next = [...messages];
    next[idx] = { ...messages[idx], id: `seg-${messages[idx].id ?? now}`, content, streaming: false, settled_at: now };
    return next;
  }
  if (!segment.text.trim()) return messages;
  const slot = answerSlot(messages, segment.submissionId);
  const before = messages[slot - 1];
  if (before?.role === "assistant" && before.content.trim() === segment.text.trim()) return messages;
  const id = freshKey(messages, `seg-${now}`);
  return insertAt(messages, slot, { id, ui_key: id, role: "assistant", content: segment.text, timestamp: now, settled_at: now });
}

/** The turn ended: the final text replaces what was streamed, or is added when nothing was. */
export function completeAnswer(
  messages: HermesChatMessage[],
  answer: { text: string; reasoning?: string; error?: string | null; submissionId?: string | null },
  now = Date.now()
): HermesChatMessage[] {
  const idx = streamingIndex(messages);
  if (idx >= 0) {
    const live = messages[idx];
    const next = [...messages];
    next[idx] = {
      ...live,
      content: answer.text || live.content,
      reasoning: answer.reasoning ?? live.reasoning,
      streaming: false,
      settled_at: now,
      error: answer.error ?? null,
    };
    return next;
  }
  if (!answer.text && !answer.error) return messages;
  const slot = answerSlot(messages, answer.submissionId);
  const before = messages[slot - 1];
  // Already shown as the turn's last piece of text.
  if (!answer.error && before?.role === "assistant" && before.content.trim() === answer.text.trim()) return messages;
  const id = freshKey(messages, `done-${now}`);
  return insertAt(messages, slot, {
    id, ui_key: id, role: "assistant", content: answer.text, reasoning: answer.reasoning,
    streaming: false, error: answer.error ?? null, timestamp: now, settled_at: now,
  });
}

/** The bot is no longer writing: an answer still marked as running becomes a normal message. */
export function settleStreamingAnswer(messages: HermesChatMessage[], now = Date.now()): HermesChatMessage[] {
  if (!messages.some((m) => m.streaming)) return messages;
  return messages.map((m) => (m.streaming ? { ...m, streaming: false, settled_at: now } : m));
}

const isAnswer = (m: HermesChatMessage) => m.role === "assistant" && Boolean((m.content || "").trim());
const timeOf = (m: HermesChatMessage) => (typeof m.timestamp === "number" ? (m.timestamp < 1e12 ? m.timestamp * 1000 : m.timestamp) : 0);

/**
 * Puts what only this device knows (just sent, still being written) behind a freshly loaded chat, without
 * showing anything twice. Before, a refresh at the wrong moment made one's own message vanish.
 */
export function mergeLiveTail(
  prev: HermesChatMessage[],
  stored: HermesChatMessage[],
  opts: { sessionId: string | null; streaming: boolean; sending?: ReadonlySet<string>; now?: number }
): HermesChatMessage[] {
  const now = opts.now ?? Date.now();
  const savedIds = new Set(stored.flatMap((m) => m.submission_ids ?? []));
  const isUnsaved = (m: HermesChatMessage) => {
    if (m.role !== "user" || !m.sent_session || m.sent_session !== opts.sessionId) return false;
    if (m.submission_ids?.some((id) => savedIds.has(id))) return false;
    const sending = m.submission_ids?.some((id) => opts.sending?.has(id));
    if (!opts.streaming && !sending && now - timeOf(m) > UNSAVED_GRACE_MS) return false;
    const text = m.content.trim();
    // Older Hermes versions store no id: same text at about the same time (the clocks may differ a little).
    return !stored.some(
      (s) => s.role === "user" && !s.submission_ids?.length && s.content.trim() === text && timeOf(s) >= timeOf(m) - 120_000
    );
  };
  const liveIdx = opts.streaming ? streamingIndex(prev) : -1;
  const liveText = liveIdx >= 0 ? prev[liveIdx].content.trim() : "";
  const unsaved = new Set(prev.filter(isUnsaved));
  // Is the question of the running answer itself still unsaved? Then no stored answer belongs to this turn.
  let ownQuestion = liveIdx - 1;
  while (ownQuestion >= 0 && prev[ownQuestion].role !== "user") ownQuestion--;
  const questionSaved = ownQuestion < 0 || !unsaved.has(prev[ownQuestion]);

  let turnStart = stored.length;
  if (questionSaved) while (turnStart > 0 && stored[turnStart - 1].role !== "user") turnStart--;
  const turn = stored.slice(turnStart);
  const isSegment = (m: HermesChatMessage) => typeof m.id === "string" && m.id.startsWith("seg-");
  const segments = new Set(prev.filter(isSegment).map((m) => m.content.trim()));
  // Without text yet ("…") it stays as long as the turn has no final answer.
  let keepLive = liveIdx >= 0 && (liveText !== "" || turn.filter(isAnswer).every((m) => segments.has(m.content.trim())));
  let rest = turn;
  if (liveText) {
    if (turn.some((m) => isAnswer(m) && m.content.trim().startsWith(liveText))) keepLive = false;
    else rest = turn.filter((m) => !(isAnswer(m) && !m.handoffs?.length && liveText.startsWith(m.content.trim())));
  }
  let lastQuestion = stored.length - 1;
  while (lastQuestion >= 0 && stored[lastQuestion].role !== "user") lastQuestion--;
  const newest = stored[lastQuestion] as HermesChatMessage | undefined;
  const newestAnswers = stored.slice(lastQuestion + 1).filter(isAnswer).map((m) => m.content.trim());
  const isMissing = (m: HermesChatMessage, i: number) => {
    if (m.role !== "assistant" || !m.settled_at || !m.content.trim()) return false;
    if (now - m.settled_at > SETTLED_GRACE_MS && !(opts.streaming && i > ownQuestion)) return false;
    let q = i - 1;
    while (q >= 0 && prev[q].role !== "user") q--;
    const question = q >= 0 ? prev[q] : undefined;
    if (question && unsaved.has(question)) return true;
    if (question && newest) {
      const same = question.submission_ids?.length && newest.submission_ids?.length
        ? question.submission_ids.some((id) => newest.submission_ids!.includes(id))
        : question.content.trim() === newest.content.trim();
      if (!same) return false;
    }
    if (newestAnswers.includes(m.content.trim())) return false;
    // The stored final answer may be formatted differently: any answer that is not an earlier segment is it.
    return isSegment(m) || newestAnswers.every((text) => segments.has(text));
  };
  const tail = prev.filter((m, i) => {
    if (unsaved.has(m)) return true;
    return i === liveIdx ? keepLive : isMissing(m, i);
  });
  if (tail.length === 0 && rest.length === turn.length) return stored;
  return [...stored.slice(0, turnStart), ...rest, ...tail];
}

/** A bubble keeps its identity on screen when its stored version arrives: no flicker, no reloaded pictures. */
export function carryUiKeys(prev: HermesChatMessage[], next: HermesChatMessage[]): HermesChatMessage[] {
  const keyed = prev.filter((m) => m.ui_key);
  if (keyed.length === 0) return next;
  const inUse = new Set(next.map((m) => m.ui_key).filter(Boolean));
  const taken = new Set<number>();
  let out = next;
  for (let k = keyed.length - 1; k >= 0; k--) {
    const m = keyed[k];
    if (inUse.has(m.ui_key)) continue;
    for (let i = next.length - 1; i >= 0 && i >= next.length - 60; i--) {
      if (taken.has(i) || out[i].ui_key || out[i].role !== m.role || out[i].content !== m.content) continue;
      if (out === next) out = [...next];
      out[i] = { ...out[i], ui_key: m.ui_key };
      taken.add(i);
      break;
    }
  }
  return out;
}

/** Shows the text of the running answer as far as it is known, in place of what this device had of it. */
export function restoreLiveAnswer(
  messages: HermesChatMessage[],
  text: string,
  submissionId?: string | null,
  now = Date.now()
): HermesChatMessage[] {
  if (!text) return messages;
  const next = [...startAnswer(messages, submissionId, now)];
  const idx = streamingIndex(next);
  next[idx] = { ...next[idx], content: text };
  return next;
}

/** What a running turn has done so far. */
export interface TurnProgress {
  /** The part being written; earlier parts, finished before a tool was used, are stored messages by now. */
  text: string;
  /** False when the events do not reach back to where that part began. */
  whole: boolean;
  done: boolean;
  /** The tool in use right now. */
  tool: string | null;
  /** Tools started so far; 0 when the beginning of the turn is no longer known. */
  steps: number;
  status: string | null;
}

/** The turn so far, rebuilt from the session's recent events (for a chat opened while the bot is working). */
export function partialAnswer(events: unknown[], generation: number | null): TurnProgress {
  let text = "";
  let whole = false;
  let done = false;
  let tool: string | null = null;
  let steps = 0;
  let status: string | null = null;
  let complete = false;
  for (const raw of events) {
    if (!raw || typeof raw !== "object") continue;
    const ev = raw as { type?: unknown; payload?: unknown; execution_generation?: unknown };
    if (generation !== null && typeof ev.execution_generation === "number" && ev.execution_generation !== generation) continue;
    const payload = (ev.payload && typeof ev.payload === "object" ? ev.payload : {}) as {
      text?: unknown;
      name?: unknown;
      tool_name?: unknown;
    };
    if (ev.type === "message.start") {
      text = "";
      whole = true;
      done = false;
      tool = null;
      steps = 0;
      status = null;
      complete = true;
    } else if (ev.type === "message.delta" && typeof payload.text === "string") {
      text += payload.text;
    } else if (ev.type === "message.interim") {
      text = "";
      whole = true;
    } else if (ev.type === "message.complete") {
      if (typeof payload.text === "string" && payload.text) text = payload.text;
      whole = true;
      done = true;
    } else if (ev.type === "tool.start") {
      const name = payload.tool_name ?? payload.name;
      tool = typeof name === "string" && name ? name : "Werkzeug";
      steps += 1;
    } else if (ev.type === "tool.complete" || ev.type === "tool.end") {
      tool = null;
    } else if (ev.type === "status.update" && typeof payload.text === "string" && payload.text) {
      status = payload.text;
    }
  }
  return { text, whole, done, tool, steps: complete ? steps : 0, status };
}

/**
 * What the answer bubble shows when a chat is opened in the middle of a turn. When the events do not reach back far
 * enough, the gateway's own copy is used: it holds the text of the whole turn in one piece, so the parts that are
 * stored messages by now are taken off its beginning.
 */
export function answerSoFar(turn: TurnProgress | null, inflight: string | undefined, stored: HermesChatMessage[]): string {
  if (!inflight || turn?.whole) return turn?.text ?? "";
  let from = stored.length;
  while (from > 0 && stored[from - 1].role !== "user") from--;
  let rest = inflight.trimStart();
  for (const m of stored.slice(from)) {
    const part = isAnswer(m) ? m.content.trim() : "";
    if (part && rest.startsWith(part)) rest = rest.slice(part.length).trimStart();
  }
  return rest;
}
