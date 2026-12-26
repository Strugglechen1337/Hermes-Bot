import { describe, expect, it } from "vitest";
import { humanSchedule, runsConstantly } from "./scheduleText";

describe("humanSchedule", () => {
  it.each([
    ["every 120m", "alle 2 Std."],
    ["every 30m", "alle 30 Min."],
    ["every 60m", "stündlich"],
    ["every 2m", "alle 2 Min."],
    ["0 8 * * *", "täglich um 8:00"],
    ["15 6 * * *", "täglich um 6:15"],
    ["0 8,18 * * *", "täglich um 8:00 und 18:00"],
    ["0 8,18 * * 1-5", "werktags um 8:00 und 18:00"],
    ["40 4 * * 1-5", "werktags um 4:40"],
    ["0 18 * * 0", "sonntags um 18:00"],
    ["0 19 * * 5", "freitags um 19:00"],
    ["0 7 * * 1", "montags um 7:00"],
    ["30 17 1 * *", "monatlich am 1. um 17:30"],
    ["0 8 1 1,4,7,10 *", "am 1. Jan, Apr, Jul, Okt um 8:00"],
    ["0 8 2-7 1,4,7,10 *", "am 2.–7. Jan, Apr, Jul, Okt um 8:00"],
    ["0 9 11 2 *", "am 11. Feb um 9:00"],
    ["*/15 * * * *", "alle 15 Min."],
    ["*/5 6-22 * * *", "alle 5 Min. von 6 bis 23 Uhr"],
    ["once at 2026-12-24 05:00", "einmalig am 24.12.2026 um 5:00"],
    ["once at 2026-11-28 08:30", "einmalig am 28.11.2026 um 8:30"],
  ])("%s → %s", (raw, expected) => {
    expect(humanSchedule(raw)).toBe(expected);
  });

  it("keeps what it does not understand", () => {
    expect(humanSchedule("@reboot")).toBe("@reboot");
    expect(humanSchedule("0 8 1 * 1")).toBe("0 8 1 * 1");
    expect(humanSchedule("")).toBe("Zeitplan nicht angegeben");
  });
});

describe("runsConstantly", () => {
  it.each(["every 2m", "every 60m", "every 1h", "*/15 * * * *", "*/5 6-22 * * *", "* * * * *", "0 * * * *"])("%s", (raw) => {
    expect(runsConstantly(raw)).toBe(true);
  });
  it.each(["every 120m", "every 2h", "every 1d", "0 8,18 * * *", "15 5 * * *", "0 */2 * * *", "once at 2026-12-24 05:00", "", null])("not %s", (raw) => {
    expect(runsConstantly(raw)).toBe(false);
  });
});
