import type { HermesDeliveryAck, HermesDeliveryOutcome, HermesHandoff, HermesProfile } from "../../shared/types";
import { getBotVisual } from "./botTheme";
import { isProfilePrivate } from "./privateVault";

/** One `message_agent` call: which teammate was asked what (optional tool call id). */
export type BotHandoff = HermesHandoff;

const HANDLE_RE = /^[a-zA-Z0-9][a-zA-Z0-9_./-]{0,63}$/;
const ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

function parseArgs(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === "object") return raw as Record<string, unknown>;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** A safe id string (tool call id, delivery id) or undefined. */
export function cleanId(raw: unknown): string | undefined {
  if (typeof raw !== "string" && typeof raw !== "number") return undefined;
  const s = String(raw).trim();
  return ID_RE.test(s) ? s : undefined;
}

/** Handle without "@", lower-cased for comparisons. */
export function normalizeHandle(handle: string): string {
  return handle.trim().replace(/^@/, "").toLowerCase();
}

/** Builds a hand-off from one tool call's arguments (object or JSON string). */
export function handoffFromArgs(rawArgs: unknown, rawCallId?: unknown): BotHandoff | null {
  const args = parseArgs(rawArgs);
  if (!args) return null;
  const targetRaw = args.target ?? args.targets ?? args.to;
  const list = Array.isArray(targetRaw) ? targetRaw : typeof targetRaw === "string" ? targetRaw.split(",") : [];
  const targets = list.map((t) => String(t).trim().replace(/^@/, "")).filter((t) => HANDLE_RE.test(t));
  if (targets.length === 0) return null;
  const message = typeof args.message === "string" ? args.message.trim() : "";
  const callId = cleanId(rawCallId);
  return { targets: Array.from(new Set(targets)), message, ...(callId ? { callId } : {}) };
}

/** All `message_agent` calls of one assistant row (`tool_calls` as stored by Hermes). */
export function extractHandoffs(rawToolCalls: unknown): BotHandoff[] {
  let calls: unknown = rawToolCalls;
  if (typeof calls === "string") {
    try {
      calls = JSON.parse(calls);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(calls)) return [];
  const out: BotHandoff[] = [];
  for (const call of calls) {
    if (!call || typeof call !== "object") continue;
    const c = call as { id?: unknown; function?: { name?: unknown; arguments?: unknown }; name?: unknown; arguments?: unknown };
    const name = c.function?.name ?? c.name;
    if (name !== "message_agent") continue;
    const handoff = handoffFromArgs(c.function?.arguments ?? c.arguments, c.id);
    if (handoff) out.push(handoff);
  }
  return out;
}

/** What the `message_agent` tool returned at once: a hand-off ack, never a reply. */
export type DeliveryAck = HermesDeliveryAck;

function ackEntry(obj: Record<string, unknown>): { to: string; deliveryId?: string; failed: boolean } {
  const to = typeof obj.to === "string" ? normalizeHandle(obj.to) : "";
  const status = typeof obj.status === "string" ? obj.status : "";
  const failed = Boolean(obj.error) || status === "failed" || status === "cancelled";
  const deliveryId = cleanId(obj.delivery_id);
  return { to, failed, ...(deliveryId ? { deliveryId } : {}) };
}

/** Parses a `message_agent` tool result (single ack, fan-out ack or error). */
export function parseDeliveryAck(raw: unknown): DeliveryAck | null {
  const obj = parseArgs(typeof raw === "string" ? raw.trim() : raw);
  if (!obj) return null;
  if (Array.isArray(obj.fan_out)) {
    const entries = obj.fan_out
      .filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === "object")
      .map(ackEntry);
    return { entries, failed: entries.length === 0 && obj.status === "failed" };
  }
  if (obj.error && !obj.delivery_id) return { entries: [], failed: true };
  if (!obj.status && !obj.delivery_id) return null;
  return { entries: [ackEntry(obj)], failed: false };
}

/** Index of the matching closing brace of a JSON object starting at `start`, or -1. */
function jsonObjectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function outcomeFrom(obj: Record<string, unknown>): HermesDeliveryOutcome | null {
  const deliveryId = cleanId(obj.delivery_id);
  const status = typeof obj.status === "string" ? obj.status : "";
  if (!deliveryId || !status) return null;
  const reply = obj.reply;
  const ts = obj.target_state;
  const targetState = TARGET_STATES.find((s) => s === ts);
  return {
    deliveryId,
    status,
    replied: status === "settled" && typeof reply === "string" && reply.trim() !== "",
    ...(targetState && status !== "settled" ? { targetState } : {}),
  };
}

const TARGET_STATES = ["waiting_approval", "waiting_clarify", "unreachable", "paused", "working"] as const;

/**
 * Delivery outcomes inside one stored row (the runner's JSON line, possibly wrapped by a
 * background-process notification). Only ids and status are kept, never the reply text.
 */
export function extractDeliveryOutcomes(text: string): HermesDeliveryOutcome[] {
  if (!text || !text.includes('"outcome"') || !text.includes("delivery_id")) return [];
  const out: HermesDeliveryOutcome[] = [];
  const re = /\{\s*"outcome"\s*:/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const end = jsonObjectEnd(text, m.index);
    if (end < 0) break;
    try {
      const obj = JSON.parse(text.slice(m.index, end + 1)) as Record<string, unknown>;
      if (Array.isArray(obj.replies)) {
        for (const r of obj.replies) if (r && typeof r === "object") {
          const o = outcomeFrom(r as Record<string, unknown>);
          if (o) out.push(o);
        }
      } else {
        const o = outcomeFrom(obj);
        if (o) out.push(o);
      }
    } catch {
      // not JSON after all
    }
    re.lastIndex = end + 1;
  }
  return out;
}

export interface ResolvedTarget {
  /** Hermes profile name used for activity lookups and the jump, or null (unknown or private). */
  profile: string | null;
  label: string;
  /** The target is a private bot: no name, no activity, no jump. */
  private?: boolean;
}

/** "@hermes" is the default profile unless a real profile "hermes" exists. */
export function resolveHandoffTarget(
  handle: string,
  profiles: HermesProfile[],
  localPrivateNames: string[] = []
): ResolvedTarget {
  const clean = handle.replace(/^@/, "");
  const byName = profiles.find((p) => p.name === clean) ?? profiles.find((p) => p.name.toLowerCase() === clean.toLowerCase());
  const match = byName ?? (clean.toLowerCase() === "hermes" ? profiles.find((p) => p.name === "default") : undefined);
  if (!match) return { profile: null, label: clean };
  if (isProfilePrivate(match, localPrivateNames)) return { profile: null, label: "Privater Bot", private: true };
  return { profile: match.name, label: getBotVisual(match).label };
}
