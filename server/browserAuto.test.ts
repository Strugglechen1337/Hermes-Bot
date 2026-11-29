import { describe, expect, it } from "vitest";
import { type AutoBrowserDeps, planOrphanRemovals, planOwnBrowserRepairs, runBrowserAutoSync } from "./browserAuto.js";

function makeDeps(over: Partial<AutoBrowserDeps> & { state: Record<string, { priv?: boolean; kind?: string; cdp?: boolean }> }) {
  const own: Record<string, { cdpPort: number; deskPort: number; label: string }> = {};
  const calls: string[] = [];
  const deps: AutoBrowserDeps = {
    profiles: () => Object.keys(over.state),
    isPrivate: (n) => Boolean(over.state[n].priv),
    kindOf: (n) => (over.state[n].kind ?? "none") as never,
    hasCdpUrl: (n) => Boolean(over.state[n].cdp),
    ownFor: (n) => own[n] ?? null,
    ownCount: () => Object.keys(own).length,
    apply: (n, k) => {
      calls.push(`apply ${n} ${k}`);
      over.state[n].kind = k;
      return { ok: true, changed: true, kind: k };
    },
    provision: async (n) => {
      calls.push(`provision ${n}`);
      own[n] = { cdpPort: 9225 + Object.keys(own).length, deskPort: 3020, label: n };
      return true;
    },
    maxOwn: 6,
    ...over,
  };
  return { deps, calls, own };
}

describe("automatic browser assignment", () => {
  it("shares the research browser with a normal bot that has none, and leaves deliberate choices alone", async () => {
    const { deps, calls } = makeDeps({
      state: { neu: {}, mia: { kind: "shopping", cdp: true }, anna: { kind: "research", cdp: true }, odd: { cdp: true } },
    });
    const log = await runBrowserAutoSync(deps);
    expect(calls).toEqual(["apply neu research"]);
    expect(log).toEqual(["neu: research browser assigned"]);
  });

  it("creates an own browser for a private bot and assigns it, once", async () => {
    const { deps, calls } = makeDeps({ state: { emma: { priv: true } } });
    expect(await runBrowserAutoSync(deps)).toEqual(["emma: own browser assigned"]);
    expect(calls).toEqual(["provision emma", "apply emma own"]);
    expect(await runBrowserAutoSync(deps)).toEqual([]); // already own
  });

  it("moves a bot that was just made private off the shared browser", async () => {
    const { deps, calls } = makeDeps({ state: { emma: { priv: true, kind: "research", cdp: true } } });
    await runBrowserAutoSync(deps);
    expect(calls).toEqual(["provision emma", "apply emma own"]);
  });

  it("reuses an existing own browser instead of creating another one", async () => {
    const { deps, calls, own } = makeDeps({ state: { emma: { priv: true, kind: "none" } } });
    own.emma = { cdpPort: 9225, deskPort: 3020, label: "x" };
    await runBrowserAutoSync(deps);
    expect(calls).toEqual(["apply emma own"]);
  });

  it("respects the limit and reports a failed creation without assigning anything", async () => {
    const limited = makeDeps({ state: { a: { priv: true } }, maxOwn: 0 });
    expect(await runBrowserAutoSync(limited.deps)).toEqual(["a: no own browser (limit of 0 reached)"]);
    const failing = makeDeps({ state: { a: { priv: true } }, provision: async () => false });
    expect(await runBrowserAutoSync(failing.deps)).toEqual(["a: own browser could not be created"]);
    expect(failing.calls).toEqual([]);
  });
});

describe("own browser watchdog", () => {
  it("restarts only after two failed checks in a row, and not more than every ten minutes", () => {
    const fails = new Map<string, number>();
    const last = new Map<string, number>();
    const t0 = 1_000_000_000;
    expect(planOwnBrowserRepairs({ emma: false }, fails, last, t0)).toEqual([]);
    expect(planOwnBrowserRepairs({ emma: false }, fails, last, t0 + 60_000)).toEqual(["emma"]);
    expect(planOwnBrowserRepairs({ emma: false }, fails, last, t0 + 120_000)).toEqual([]); // cooling down
    expect(planOwnBrowserRepairs({ emma: false }, fails, last, t0 + 11 * 60_000)).toEqual(["emma"]);
  });

  it("forgets earlier failures once the browser answers", () => {
    const fails = new Map<string, number>();
    const last = new Map<string, number>();
    planOwnBrowserRepairs({ emma: false }, fails, last, 1);
    planOwnBrowserRepairs({ emma: true }, fails, last, 2);
    expect(planOwnBrowserRepairs({ emma: false }, fails, last, 3)).toEqual([]);
  });
});

describe("own browser of a deleted bot", () => {
  it("is removed only after the bot was missing twice in a row", () => {
    const seen = new Map<string, number>();
    expect(planOrphanRemovals(["emma"], new Set(["mia"]), true, seen)).toEqual([]);
    expect(planOrphanRemovals(["emma"], new Set(["mia"]), true, seen)).toEqual(["emma"]);
  });

  it("forgets a missing bot that is back, and never removes while the profiles folder looks unusable", () => {
    const seen = new Map<string, number>();
    planOrphanRemovals(["emma"], new Set(), true, seen);
    expect(planOrphanRemovals(["emma"], new Set(["emma"]), true, seen)).toEqual([]);
    expect(planOrphanRemovals(["emma"], new Set(), true, seen)).toEqual([]); // counter restarted
    expect(planOrphanRemovals(["emma"], new Set(), false, seen)).toEqual([]);
    expect(planOrphanRemovals(["emma"], new Set(), false, seen)).toEqual([]);
  });

  it("leaves bots that still exist alone", () => {
    const seen = new Map<string, number>();
    for (let i = 0; i < 3; i++) expect(planOrphanRemovals(["emma", "mia"], new Set(["emma", "mia"]), true, seen)).toEqual([]);
  });
});
