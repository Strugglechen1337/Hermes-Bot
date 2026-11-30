import type { HermesChatMessage } from "../../shared/types";

/** The store's row id of a message, when it has a numeric one. */
export function rowId(m: HermesChatMessage): number | null {
  if (typeof m.id === "number" && Number.isFinite(m.id)) return m.id;
  if (typeof m.row_id === "number" && Number.isFinite(m.row_id)) return m.row_id;
  if (typeof m.id === "string" && /^\d+$/.test(m.id)) return Number(m.id);
  return null;
}

function oldestRowId(list: HermesChatMessage[]): number | null {
  let min: number | null = null;
  for (const m of list) {
    const id = rowId(m);
    if (id !== null && (min === null || id < min)) min = id;
  }
  return min;
}

/**
 * A fresh download holds only the newest page (500 messages). Messages loaded further back with "Ältere laden"
 * are older than everything in it and must survive the background refresh: keep them in front.
 */
export function keepOlderMessages(prev: HermesChatMessage[], fresh: HermesChatMessage[]): HermesChatMessage[] {
  const freshOldest = oldestRowId(fresh);
  if (freshOldest === null) return fresh;
  const older = prev.filter((m) => {
    const id = rowId(m);
    return id !== null && id < freshOldest;
  });
  return older.length > 0 ? [...older, ...fresh] : fresh;
}

/** From a page loaded further back: only the messages older than the oldest one already shown. */
export function olderThanShown(shown: HermesChatMessage[], page: HermesChatMessage[]): HermesChatMessage[] {
  const oldest = oldestRowId(shown);
  if (oldest === null) return [];
  return page.filter((m) => {
    const id = rowId(m);
    return id !== null && id < oldest;
  });
}
