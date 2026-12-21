import { cleanId } from "./botHandoff";
import { hermesWs } from "./hermesWs";

/**
 * One row of Hermes `bot_delivery.list`: a request this bot made that is still open (or failed in
 * the last day). Only ids and states are kept; the row's message preview and error text never are.
 */
export interface LiveDelivery {
  deliveryId: string;
  state: "queued" | "claimed" | "working" | "waiting_on_you" | "failed";
  /** For `waiting_on_you`: what the target bot is waiting for. */
  waitingOn?: "approval" | "clarify";
  /** For `failed`: Hermes says the outcome is unknown (the request may still run). */
  unknownOutcome?: boolean;
}

const STATES = new Set<LiveDelivery["state"]>(["queued", "claimed", "working", "waiting_on_you", "failed"]);

/** Parses a `bot_delivery.list` result defensively into a map by delivery id. */
export function parseLiveDeliveries(result: unknown): Map<string, LiveDelivery> {
  const out = new Map<string, LiveDelivery>();
  const rows = result && typeof result === "object" ? (result as { deliveries?: unknown }).deliveries : null;
  if (!Array.isArray(rows)) return out;
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const deliveryId = cleanId(r.delivery_id);
    const state = r.state as LiveDelivery["state"];
    if (!deliveryId || !STATES.has(state)) continue;
    const row: LiveDelivery = { deliveryId, state };
    if (state === "waiting_on_you" && (r.waiting_on === "approval" || r.waiting_on === "clarify")) row.waitingOn = r.waiting_on;
    if (state === "failed" && r.reason === "unknown_outcome") row.unknownOutcome = true;
    out.set(deliveryId, row);
  }
  return out;
}

/** An older gateway without the method: stop asking and fall back to profile activity. */
export function isUnsupportedMethodError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  // Hermes answers -32601 with "unknown method: <name> — not available on this Hermes backend".
  return /unknown method|method not found|not available on this Hermes backend/i.test(msg);
}

/** Open requests of `profile` (the asking bot), read-only. Hermes routes by `profile`. */
export async function fetchLiveDeliveries(profile: string): Promise<Map<string, LiveDelivery>> {
  const result = await hermesWs.call("bot_delivery.list", { profile }, 15_000);
  return parseLiveDeliveries(result);
}

export const NO_LIVE_DELIVERIES: Map<string, LiveDelivery> = new Map();

/** True when both maps hold the same states (avoids re-rendering on an unchanged poll). */
export function sameLiveDeliveries(a: Map<string, LiveDelivery>, b: Map<string, LiveDelivery>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    const w = b.get(k);
    if (!w || w.state !== v.state || w.waitingOn !== v.waitingOn || w.unknownOutcome !== v.unknownOutcome) return false;
  }
  return true;
}
