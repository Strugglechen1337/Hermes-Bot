import type { HermesProfile } from "../../shared/types";
import { getBotVisual } from "./botTheme";

/** One `message_agent` call: which teammate was asked what. */
export interface BotHandoff {
  /** Handles as the bot wrote them, without "@" (e.g. "mia-einkauf", "hermes"). */
  targets: string[];
  message: string;
}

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

/** Builds a hand-off from one tool call's arguments (object or JSON string). */
export function handoffFromArgs(rawArgs: unknown): BotHandoff | null {
  const args = parseArgs(rawArgs);
  if (!args) return null;
  const targetRaw = args.target ?? args.targets ?? args.to;
  const list = Array.isArray(targetRaw) ? targetRaw : typeof targetRaw === "string" ? targetRaw.split(",") : [];
  const targets = list
    .map((t) => String(t).trim().replace(/^@/, ""))
    .filter((t) => /^[a-zA-Z0-9][a-zA-Z0-9_./-]{0,63}$/.test(t));
  if (targets.length === 0) return null;
  const message = typeof args.message === "string" ? args.message.trim() : "";
  return { targets: Array.from(new Set(targets)), message };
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
    const fn = (call as { function?: { name?: unknown; arguments?: unknown } }).function;
    const name = fn?.name ?? (call as { name?: unknown }).name;
    if (name !== "message_agent") continue;
    const handoff = handoffFromArgs(fn?.arguments ?? (call as { arguments?: unknown }).arguments);
    if (handoff) out.push(handoff);
  }
  return out;
}

export interface ResolvedTarget {
  /** Hermes profile name used for activity lookups, or null for an unknown handle. */
  profile: string | null;
  label: string;
}

/** "@hermes" is the default profile unless a real profile "hermes" exists. */
export function resolveHandoffTarget(handle: string, profiles: HermesProfile[]): ResolvedTarget {
  const clean = handle.replace(/^@/, "");
  const byName = profiles.find((p) => p.name === clean);
  const match = byName ?? (clean === "hermes" ? profiles.find((p) => p.name === "default") : undefined);
  if (!match) return { profile: null, label: clean };
  return { profile: match.name, label: getBotVisual(match).label };
}
