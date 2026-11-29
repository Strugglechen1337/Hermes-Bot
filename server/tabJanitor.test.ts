import { describe, expect, it } from "vitest";
import { planTabClosures, runTabJanitorOnce, type JanitorRule, type PageTarget } from "./tabJanitor.js";

const MIN = 60_000;
const page = (id: string): PageTarget => ({ id, type: "page", url: `https://example.com/${id}` });

describe("planTabClosures", () => {
  it("keeps the newest tab(s), only closes old tabs, and only when the bots are idle", () => {
    const seen = new Map<string, number>();
    const targets = [page("a"), page("b"), page("c"), { id: "sw", type: "service_worker" }];
    expect(planTabClosures(targets, seen, 0, { minAgeMs: 5 * MIN, keep: 1 }, true)).toEqual([]); // all new
    // "c" is opened later, so it is the newest
    seen.set("a", 0);
    seen.set("b", 1 * MIN);
    seen.set("c", 2 * MIN);
    expect(planTabClosures(targets, seen, 10 * MIN, { minAgeMs: 5 * MIN, keep: 1 }, true).sort()).toEqual(["a", "b"]);
    expect(planTabClosures(targets, seen, 10 * MIN, { minAgeMs: 5 * MIN, keep: 2 }, true)).toEqual(["a"]);
    expect(planTabClosures(targets, seen, 10 * MIN, { minAgeMs: 5 * MIN, keep: 1 }, false)).toEqual([]); // a bot works
    expect(planTabClosures(targets, seen, 3 * MIN, { minAgeMs: 5 * MIN, keep: 1 }, true)).toEqual([]); // too young
  });
  it("forgets tabs that are gone and never closes the last tab", () => {
    const seen = new Map<string, number>([["gone", 0]]);
    expect(planTabClosures([page("only")], seen, 99 * MIN, { minAgeMs: 0, keep: 0 }, true)).toEqual([]);
    expect(seen.has("gone")).toBe(false);
  });
});

describe("runTabJanitorOnce", () => {
  it("closes old tabs in a browser that exists, skips recording ones and missing browsers", async () => {
    const rules: JanitorRule[] = [
      { name: "research", port: 1, idleMs: 3 * MIN, minAgeMs: 5 * MIN, keep: 1 },
      { name: "shopping", port: 2, idleMs: 3 * MIN, minAgeMs: 5 * MIN, keep: 1 },
      { name: "none", port: 3, idleMs: 3 * MIN, minAgeMs: 5 * MIN, keep: 1 },
    ];
    const seen = new Map<number, Map<string, number>>();
    seen.set(1, new Map([["x", 0], ["y", 8 * MIN]]));
    seen.set(2, new Map([["p", 0], ["q", 8 * MIN]]));
    const closedIds: string[] = [];
    const closed = await runTabJanitorOnce(seen, rules, {
      now: () => 20 * MIN,
      lastActivityMs: async () => 10 * MIN, // idle for 10 min
      fetchTargets: async (port) => {
        if (port === 3) throw new Error("down");
        return port === 1 ? [page("x"), page("y")] : [page("p"), page("q")];
      },
      closeTarget: async (port, id) => {
        closedIds.push(`${port}:${id}`);
      },
      recording: (port) => port === 2,
    });
    expect(closed).toEqual({ research: 1 });
    expect(closedIds).toEqual(["1:x"]);
  });
  it("does nothing while a bot was active a moment ago", async () => {
    const rules: JanitorRule[] = [{ name: "research", port: 1, idleMs: 3 * MIN, minAgeMs: 0, keep: 1 }];
    const seen = new Map<number, Map<string, number>>([[1, new Map([["x", 0], ["y", 1]])]]);
    const closed = await runTabJanitorOnce(seen, rules, {
      now: () => 10 * MIN,
      lastActivityMs: async () => 10 * MIN - 20_000,
      fetchTargets: async () => [page("x"), page("y")],
      closeTarget: async () => undefined,
      recording: () => false,
    });
    expect(closed).toEqual({});
  });
});
