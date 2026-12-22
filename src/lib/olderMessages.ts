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

function sameAnchorMessage(a: HermesChatMessage, b: HermesChatMessage): boolean {
  if (a.role !== b.role) return false;
  if ((a.content || "") !== (b.content || "")) return false;
  // Same calls (targets, text, and ids where both sides know them), not just the same count.
  // A WebSocket snapshot may lack ids the REST page has; outcomes may arrive later and are not compared.
  const ha = a.handoffs || [];
  const hb = b.handoffs || [];
  if (ha.length !== hb.length) return false;
  for (let i = 0; i < ha.length; i++) {
    if (ha[i].targets.join(",") !== hb[i].targets.join(",") || ha[i].message !== hb[i].message) return false;
    if (ha[i].callId && hb[i].callId && ha[i].callId !== hb[i].callId) return false;
  }
  return !(a.tool_call_id && b.tool_call_id && a.tool_call_id !== b.tool_call_id);
}

/**
 * A fresh download holds only the newest page (500 messages). Messages loaded further back with "Ältere laden"
 * (or already delivered in full by WebSocket `session.resume` without numeric row IDs) are older than everything
 * in the 500-row REST page and must survive the background refresh: keep them in front.
 */
export function keepOlderMessages(prev: HermesChatMessage[], fresh: HermesChatMessage[]): HermesChatMessage[] {
  if (fresh.length === 0) return prev;
  const freshOldest = oldestRowId(fresh);
  if (freshOldest !== null) {
    // Preserve every message before the first item in `prev` whose numeric row_id >= freshOldest.
    // This keeps BOTH previously paged numeric older messages AND earlier synthetic-ID WS messages
    // intact across the 2nd, 3rd, and subsequent background REST syncs.
    const cutIdx = prev.findIndex((m) => {
      const id = rowId(m);
      return id !== null && id >= freshOldest;
    });
    if (cutIdx > 0) {
      return [...prev.slice(0, cutIdx), ...fresh];
    }
    const olderById = prev.filter((m) => {
      const id = rowId(m);
      return id !== null && id < freshOldest;
    });
    if (olderById.length > 0) return [...olderById, ...fresh];
  }
  // When `prev` came from WebSocket `session.resume` (synthetic `m-0..m-N` IDs, so `rowId` is null)
  // and holds more history than the 500-row REST page (e.g. Nova with 1200+ DB rows), align `fresh[0]`
  // in `prev` so the chat never shrinks violently from 510 -> 195 messages on the 800ms sync.
  if (prev.length > fresh.length && oldestRowId(prev) === null) {
    const head = fresh[0];
    const second = fresh[1];
    // Search from the expected offset (`prev.length - fresh.length`) outward for an exact 1-or-2-message anchor
    const expected = prev.length - fresh.length;
    for (let delta = 0; delta <= prev.length; delta++) {
      for (const candidate of [expected - delta, expected + delta]) {
        if (candidate <= 0 || candidate >= prev.length) continue;
        if (
          sameAnchorMessage(prev[candidate], head) &&
          (!second || candidate + 1 >= prev.length || sameAnchorMessage(prev[candidate + 1], second))
        ) {
          return [...prev.slice(0, candidate), ...fresh];
        }
      }
    }
  }
  return fresh;
}

/** From a page loaded further back: only the messages older than the oldest one already shown. */
export function olderThanShown(shown: HermesChatMessage[], page: HermesChatMessage[]): HermesChatMessage[] {
  const oldest = oldestRowId(shown);
  if (oldest !== null) {
    return page.filter((m) => {
      const id = rowId(m);
      return id !== null && id < oldest;
    });
  }
  // Fallback when shown only has synthetic WS IDs: drop items matching the head of `shown`
  if (shown.length === 0) return page;
  const head = shown[0];
  const idx = page.findIndex((m) => sameAnchorMessage(m, head));
  return idx > 0 ? page.slice(0, idx) : [];
}
