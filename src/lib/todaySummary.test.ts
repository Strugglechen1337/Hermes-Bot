import { describe, expect, it } from "vitest";
import type { TodayRunDto } from "./hermesApi";
import { countToday, notableRuns, todayLine } from "./todaySummary";

const run = (at: number, outcome: TodayRunDto["outcome"]): TodayRunDto => ({
  bot: "mika",
  botLabel: "Mika",
  routine: "Mails",
  at,
  outcome,
  tokens: 1,
  preview: outcome === "reported" ? "Neue Mail" : "",
});

describe("today's summary", () => {
  it("counts the runs and writes one line without zero parts", () => {
    const runs = [run(1, "reported"), run(2, "silent"), run(3, "silent"), run(4, "skipped"), run(5, "failed")];
    expect(todayLine(countToday(runs))).toBe("5 Routine-Läufe · 1 mit Meldung · 2 still · 1 übersprungen · 1 Fehler");
    expect(todayLine(countToday([run(1, "silent")]))).toBe("1 Routine-Lauf · 1 still");
    expect(todayLine(countToday([]))).toBe("Heute ist noch keine Routine gelaufen.");
  });

  it("lists only runs worth reading, newest first", () => {
    const runs = [run(1, "reported"), run(2, "silent"), run(3, "failed"), run(4, "skipped")];
    expect(notableRuns(runs).map((r) => r.at)).toEqual([3, 1]);
  });
});
