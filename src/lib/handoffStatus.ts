import type { HermesChatMessage, HermesDeliveryOutcome } from "../../shared/types";
import { normalizeHandle, parseDeliveryAck, type BotHandoff, type DeliveryAck } from "./botHandoff";
import { isInternalBotNoiseMessage } from "./unreadStore";

/**
 * Per-target state of one hand-off. Only an outcome matched by delivery id becomes "answered":
 * that means a reply arrived, not that the task is done. Everything unproven stays "open".
 */
export type HandoffTargetState = "open" | "answered" | "finished" | "failed";

/** Why a target is still open, as Hermes reports it (`target_state`), or "unclear" for an ambiguous delivery. */
export type HandoffOpenReason = NonNullable<HermesDeliveryOutcome["targetState"]> | "unclear";

export interface HandoffStatus {
  /** Keyed by normalized handle (lower-case, no "@"). */
  targets: Record<string, HandoffTargetState>;
  /** Only for open targets with a reported reason. */
  reasons?: Record<string, HandoffOpenReason>;
  /**
   * Open targets whose wait Hermes reported as over (outcome `pending`/`queued`/`claimed`): the request
   * is still on their side, but its answer will not wake the asking bot.
   */
  expired?: Record<string, true>;
}

/** A human turn starts a new conversation round (internal wake-ups and bot DMs do not). */
export function isHumanTurn(m: HermesChatMessage): boolean {
  return m.role === "user" && !isInternalBotNoiseMessage(m);
}

/** Round number of every message (0 before the first human turn). */
export function messageRounds(messages: HermesChatMessage[]): number[] {
  let round = 0;
  return messages.map((m) => (isHumanTurn(m) ? ++round : round));
}

function outcomeState(status: string, replied: boolean): HandoffTargetState {
  if (status === "settled") return replied ? "answered" : "finished";
  if (status === "failed" || status === "cancelled") return "failed";
  // queued, claimed, pending, and ambiguous (Hermes: "it may still run") stay open.
  return "open";
}

function applyOutcome(status: HandoffStatus, target: string, o: HermesDeliveryOutcome): void {
  const state = outcomeState(o.status, o.replied);
  status.targets[target] = state;
  const reason: HandoffOpenReason | undefined =
    state !== "open" ? undefined : o.targetState ?? (o.status === "ambiguous" ? "unclear" : undefined);
  if (reason) status.reasons = { ...(status.reasons || {}), [target]: reason };
  else if (status.reasons?.[target]) {
    const rest = { ...status.reasons };
    delete rest[target];
    status.reasons = rest;
  }
  const waitOver = state === "open" && (o.status === "pending" || o.status === "queued" || o.status === "claimed");
  if (waitOver) status.expired = { ...(status.expired || {}), [target]: true };
  else if (status.expired?.[target]) {
    const rest = { ...status.expired };
    delete rest[target];
    status.expired = rest;
  }
}

function openStatus(h: BotHandoff): HandoffStatus {
  const targets: Record<string, HandoffTargetState> = {};
  for (const t of h.targets) targets[normalizeHandle(t)] = "open";
  return { targets };
}

/**
 * Applies a tool ack to a hand-off's status and returns delivery id → target handle.
 * A single-target call may use an ack without a name; a fan-out ack is matched by name only.
 */
export function applyAck(h: BotHandoff, status: HandoffStatus, ack: DeliveryAck): Map<string, string> {
  const ids = new Map<string, string>();
  const handles = h.targets.map(normalizeHandle);
  if (ack.failed) {
    for (const t of handles) status.targets[t] = "failed";
    return ids;
  }
  for (const e of ack.entries) {
    const target = e.to && handles.includes(e.to) ? e.to : !e.to && handles.length === 1 ? handles[0] : null;
    if (!target) continue;
    if (e.failed) status.targets[target] = "failed";
    if (e.deliveryId) ids.set(e.deliveryId, target);
  }
  return ids;
}

/**
 * Status of every stored hand-off, keyed `${messageIndex}:${handoffIndex}`.
 * Results link to a call only through its tool call id within the same session and round;
 * outcomes link to a target only through the delivery id that call's ack returned.
 * Calls without an id, or with an id used twice in one round, stay "open".
 */
export function resolveHandoffStatuses(messages: HermesChatMessage[]): Map<string, HandoffStatus> {
  const rounds = messageRounds(messages);
  const result = new Map<string, HandoffStatus>();
  const byCall = new Map<string, { key: string; handoff: BotHandoff; dup: boolean; acked: boolean }>();
  const byDelivery = new Map<string, { status: HandoffStatus; target: string } | null>();

  messages.forEach((m, i) => {
    if (m.role === "assistant" && m.handoffs?.length) {
      m.handoffs.forEach((h, hi) => {
        const key = `${i}:${hi}`;
        result.set(key, openStatus(h));
        if (!h.callId) return;
        const callKey = `${rounds[i]}|${h.callId}`;
        const prev = byCall.get(callKey);
        if (prev) {
          prev.dup = true;
          return;
        }
        byCall.set(callKey, { key, handoff: h, dup: false, acked: false });
      });
    }
    if (m.role === "tool" && m.tool_call_id) {
      const call = byCall.get(`${rounds[i]}|${m.tool_call_id}`);
      if (call && !call.dup && !call.acked) {
        const ack = m.delivery_ack ?? parseDeliveryAck(m.content);
        const status = result.get(call.key);
        if (ack && status) {
          call.acked = true;
          for (const [id, target] of applyAck(call.handoff, status, ack)) {
            // A delivery id seen twice is ambiguous: never pick one.
            byDelivery.set(id, byDelivery.has(id) ? null : { status, target });
          }
        }
      }
    }
    for (const o of m.delivery_outcomes || []) {
      const hit = byDelivery.get(o.deliveryId);
      if (hit) applyOutcome(hit.status, hit.target, o);
    }
  });
  return result;
}

/** A hand-off seen live in the current turn (before the stored history has it). */
export interface LiveHandoff {
  handoff: BotHandoff;
  status: HandoffStatus;
}

export function newLiveHandoff(h: BotHandoff): LiveHandoff {
  return { handoff: h, status: openStatus(h) };
}

/** Adds a live call; repeated start/progress events of the same call are merged. */
export function addLiveHandoff(list: LiveHandoff[], h: BotHandoff): LiveHandoff[] {
  const same = (x: LiveHandoff) =>
    h.callId || x.handoff.callId
      ? x.handoff.callId === h.callId
      : x.handoff.message === h.message && x.handoff.targets.join() === h.targets.join();
  return list.some(same) ? list : [...list, newLiveHandoff(h)];
}

/** Applies a live tool result (`tool.complete`) to the call with the same id. */
export function applyLiveResult(list: LiveHandoff[], callId: string | undefined, result: unknown): LiveHandoff[] {
  if (!callId) return list;
  const ack = parseDeliveryAck(result);
  if (!ack) return list;
  return list.map((x) => {
    if (x.handoff.callId !== callId) return x;
    const status: HandoffStatus = { targets: { ...x.status.targets } };
    applyAck(x.handoff, status, ack);
    return { ...x, status };
  });
}

function sameText(a: BotHandoff, b: BotHandoff): boolean {
  const ta = a.targets.map(normalizeHandle).sort().join();
  const tb = b.targets.map(normalizeHandle).sort().join();
  return ta === tb && a.message.trim() === b.message.trim();
}

/**
 * Live calls the stored history does not show yet. A stored call with the same id replaces its live
 * entry; without ids, a stored call of the latest round with the same targets and text replaces at
 * most one live entry, so two real identical calls both stay visible.
 */
export function pendingLiveHandoffs(messages: HermesChatMessage[], live: LiveHandoff[]): LiveHandoff[] {
  if (live.length === 0) return live;
  const storedIds = new Set<string>();
  for (const m of messages) for (const h of m.handoffs || []) if (h.callId) storedIds.add(h.callId);
  let lastHuman = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (isHumanTurn(messages[i])) {
      lastHuman = i;
      break;
    }
  }
  const unmatched: BotHandoff[] = [];
  for (let i = lastHuman + 1; i < messages.length; i++) {
    for (const h of messages[i].handoffs || []) if (!h.callId) unmatched.push(h);
  }
  return live.filter((x) => {
    if (x.handoff.callId && storedIds.has(x.handoff.callId)) return false;
    const idx = unmatched.findIndex((h) => sameText(h, x.handoff));
    if (idx >= 0) {
      unmatched.splice(idx, 1);
      return false;
    }
    return true;
  });
}

/** Comparable fingerprint of a message's hand-off data (cache and paging checks). */
export function handoffSignature(m: HermesChatMessage): string {
  const h = (m.handoffs || []).map((x) => `${x.callId || ""}>${x.targets.join(",")}>${x.message}`).join("|");
  const o = (m.delivery_outcomes || [])
    .map((x) => `${x.deliveryId}=${x.status}${x.replied ? "+" : ""}${x.targetState || ""}`)
    .join("|");
  const a = m.delivery_ack ? JSON.stringify(m.delivery_ack) : "";
  return `${h}#${o}#${m.tool_call_id || ""}#${a}`;
}
