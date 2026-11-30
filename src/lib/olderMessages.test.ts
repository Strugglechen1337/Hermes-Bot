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

  it("only takes messages older than the oldest shown one from a page", () => {
    expect(ids(olderThanShown([m(10), m(11)], [m(7), m(8), m(9), m(10)]))).toEqual([7, 8, 9]);
    expect(ids(olderThanShown([m(10)], [m(10), m(11)]))).toEqual([]);
    expect(olderThanShown([m("x")], [m(1)])).toEqual([]);
  });
});
