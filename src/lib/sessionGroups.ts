import type { HermesSessionSummary } from "../../shared/types";
import { toTimestampMs } from "./format";

export interface SessionGroup {
  label: string;
  items: HermesSessionSummary[];
}

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Groups chats under Heute / Gestern / Diese Woche / Älter, newest first. */
export function groupSessionsByDay(sessions: HermesSessionSummary[], nowMs = Date.now()): SessionGroup[] {
  const today = startOfDay(nowMs);
  const dayMs = 86_400_000;
  const buckets: SessionGroup[] = [
    { label: "Heute", items: [] },
    { label: "Gestern", items: [] },
    { label: "Diese Woche", items: [] },
    { label: "Älter", items: [] },
  ];
  const stamp = (s: HermesSessionSummary) => toTimestampMs(s.last_active) ?? toTimestampMs(s.started_at) ?? 0;
  for (const s of [...sessions].sort((a, b) => stamp(b) - stamp(a))) {
    const t = stamp(s);
    const idx = t >= today ? 0 : t >= today - dayMs ? 1 : t >= today - 6 * dayMs ? 2 : 3;
    buckets[idx].items.push(s);
  }
  return buckets.filter((b) => b.items.length > 0);
}
