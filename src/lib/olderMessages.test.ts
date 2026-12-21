import { describe, expect, it } from "vitest";
import type { HermesChatMessage } from "../../shared/types";
import { keepOlderMessages, olderThanShown } from "./olderMessages";

const m = (id: number | string, content = `m${id}`): HermesChatMessage => ({ id, role: "assistant", content });
const ids = (list: HermesChatMessage[]) => list.map((x) => x.id);

describe("messages loaded further back", () => {
  it("survive a refresh of the newest page", () => {
    const prev = [m(1), m(2), m(10), m(11)];
    const fresh = [m(10), m(11), m(12)];
    expect(ids(keepOlderMessages(prev, fresh))).toEqual([1, 2, 10, 11, 12]);
  });

  it("leave the fresh page alone when nothing older was loaded or ids are not numeric", () => {
    expect(ids(keepOlderMessages([m(10), m(11)], [m(10), m(11), m(12)]))).toEqual([10, 11, 12]);
    expect(ids(keepOlderMessages([m(1)], [m("inflight")]))).toEqual(["inflight"]);
  });

  it("preserves older WebSocket messages (m-0..m-N without row_id) across 1st and 2nd REST syncs", () => {
    const wsFull = [m("m-0", "alt-1"), m("m-1", "alt-2"), m("m-2", "neu-1"), m("m-3", "neu-2")];
    const restTail1 = [m(200, "neu-1"), m(201, "neu-2")];
    const afterFirstSync = keepOlderMessages(wsFull, restTail1);
    expect(ids(afterFirstSync)).toEqual(["m-0", "m-1", 200, 201]);
    const restTail2 = [m(200, "neu-1"), m(201, "neu-2"), m(202, "neu-3")];
    expect(ids(keepOlderMessages(afterFirstSync, restTail2))).toEqual(["m-0", "m-1", 200, 201, 202]);
  });

  it("only takes messages older than the oldest shown one from a page", () => {
    expect(ids(olderThanShown([m(10), m(11)], [m(7), m(8), m(9), m(10)]))).toEqual([7, 8, 9]);
    expect(ids(olderThanShown([m(10)], [m(10), m(11)]))).toEqual([]);
    expect(olderThanShown([m("x")], [m(1)])).toEqual([]);
  });
});

describe("hand-off aware comparisons (v4.53.0)", () => {
  const ho = (targets: string[], message: string, callId?: string): HermesChatMessage => ({
    role: "assistant",
    content: "",
    handoffs: [{ targets, message, ...(callId ? { callId } : {}) }],
  });
  it("treats changed targets with the same count as a different anchor", () => {
    const shown = [ho(["nina"], "A"), m("x")];
    const page = [m("p"), ho(["mia"], "A"), ho(["nina"], "A")];
    expect(olderThanShown(shown, page).length).toBe(2);
  });
  it("still anchors when only one side knows the call id", () => {
    const shown = [ho(["nina"], "A", "c1"), m("x")];
    const page = [m(1), ho(["nina"], "A")];
    expect(olderThanShown(shown, page).length).toBe(1);
    expect(olderThanShown([ho(["nina"], "A", "c1")], [m(1), ho(["nina"], "A", "c2")])).toEqual([]);
  });
});
