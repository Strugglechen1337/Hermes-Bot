import { describe, expect, it } from "vitest";
import { emptyRunShare, formatTokens, totalRoutineTokens, usageLine } from "./routineUsage";

const u = (runs: number, skipped: number, silent: number, tokens: number) => ({ runs, skipped, silent, tokens, lastAt: 1, lastEnd: "cron_complete" });

describe("routine usage display", () => {
  it("writes token counts the German way", () => {
    expect(formatTokens(850)).toBe("850");
    expect(formatTokens(340_400)).toBe("340 Tsd.");
    expect(formatTokens(2_140_000)).toBe("2,1 Mio.");
    expect(formatTokens(71_000_000)).toBe("71 Mio.");
  });

  it("names the empty runs only when there are enough and many of them", () => {
    expect(emptyRunShare(u(3, 0, 3, 1))).toBeNull();
    expect(emptyRunShare(u(10, 2, 6, 1))).toBe(75);
    expect(usageLine(u(304, 0, 229, 71_000_000))).toBe("Woche: 71 Mio. Token · 75 % ohne Ergebnis");
    expect(usageLine(u(7, 0, 1, 900_000))).toBe("Woche: 900 Tsd. Token");
    expect(usageLine(u(8, 5, 2, 600_000))).toBe("Woche: 600 Tsd. Token · 5× übersprungen");
    expect(usageLine(undefined)).toBe("");
  });

  it("adds up all bots' routines", () => {
    expect(totalRoutineTokens({ mika: { a: u(1, 0, 0, 5) }, nova: { b: u(1, 0, 0, 7), c: u(1, 0, 0, 1) } })).toBe(13);
  });
});
