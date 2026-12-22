import { afterEach, describe, expect, it, vi } from "vitest";
import type { HermesChatMessage } from "../../shared/types";
import { memoByText } from "./memoByText";
import { applyStreamDeltas, createDeltaBatcher, type PendingDeltas } from "./streamDeltas";

afterEach(() => vi.useRealTimers());

describe("applyStreamDeltas", () => {
  const user: HermesChatMessage = { role: "user", content: "Hi" };

  it("starts a streaming message and appends to it, keeping older message objects", () => {
    const a = applyStreamDeltas([user], { text: "Hal", reasoning: "" }, null, 5);
    expect(a[1]).toMatchObject({ id: "stream-5", role: "assistant", content: "Hal", streaming: true, timestamp: 5 });
    const b = applyStreamDeltas(a, { text: "lo", reasoning: "denke" });
    expect(b[1]).toMatchObject({ content: "Hallo", reasoning: "denke", streaming: true });
    expect(b[0]).toBe(user);
  });

  it("starts a new message after a finished one and ignores empty input", () => {
    const done: HermesChatMessage = { role: "assistant", content: "alt" };
    expect(applyStreamDeltas([done], { text: "", reasoning: "" })).toEqual([done]);
    const next = applyStreamDeltas([done], { text: "", reasoning: "r" }, null, 9);
    expect(next[1]).toMatchObject({ content: "", reasoning: "r", streaming: true });
  });
});

describe("createDeltaBatcher", () => {
  it("hands over many chunks as one, in order, and flushes early on demand", () => {
    vi.useFakeTimers();
    const out: [PendingDeltas, string | null][] = [];
    const b = createDeltaBatcher((d, sid) => out.push([d, sid]), 32);
    for (const c of ["a", "b", "c"]) b.push("text", c, "s1");
    b.push("reasoning", "x", "s1");
    expect(out).toHaveLength(0);
    vi.advanceTimersByTime(32);
    expect(out).toEqual([[{ text: "abc", reasoning: "x" }, "s1"]]);
    b.push("text", "d", "s1");
    b.flush();
    b.flush();
    expect(out[1]).toEqual([{ text: "d", reasoning: "" }, "s1"]);
    vi.advanceTimersByTime(100);
    expect(out).toHaveLength(2);
  });

  it("never mixes sessions and drops buffered text on clear", () => {
    vi.useFakeTimers();
    const out: [PendingDeltas, string | null][] = [];
    const b = createDeltaBatcher((d, sid) => out.push([d, sid]));
    b.push("text", "eins", "s1");
    b.push("text", "zwei", "s2");
    expect(out).toEqual([[{ text: "eins", reasoning: "" }, "s1"]]);
    b.clear();
    vi.advanceTimersByTime(100);
    expect(out).toHaveLength(1);
  });
});

describe("memoByText", () => {
  it("parses each text once and evicts the oldest past the limit", () => {
    const fn = vi.fn((t: string) => ({ len: t.length }));
    const m = memoByText(fn, 2);
    expect(m("aa")).toBe(m("aa"));
    expect(fn).toHaveBeenCalledTimes(1);
    m("b");
    m("aa"); // refreshed, so "b" is now the oldest
    m("ccc");
    m("aa");
    expect(fn).toHaveBeenCalledTimes(3);
    m("b");
    expect(fn).toHaveBeenCalledTimes(4);
  });

  it("caches null results too", () => {
    const fn = vi.fn(() => null);
    const m = memoByText(fn);
    m("x");
    m("x");
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
