import { describe, expect, it } from "vitest";
import { routineNameFromTitle, usageFromRows } from "./routineUsage.js";

describe("routine usage", () => {
  it("takes the routine's name from a run's title", () => {
    expect(routineNameFromTitle("Mika: Wichtige Mails melden · Nov 30 14:01")).toBe("Mika: Wichtige Mails melden");
    expect(routineNameFromTitle("Citrix- & IT-Morgen-Briefing · Dec 1 4:44")).toBe("Citrix- & IT-Morgen-Briefing");
  });

  it("counts runs, skipped and silent runs and tokens, and remembers the newest end", () => {
    const t = "Mails · Nov 30 13:";
    const usage = usageFromRows([
      { title: `${t}31`, endReason: "cron_complete", tokens: 300, startedAt: 10, lastReply: "[SILENT]" },
      { title: `${t}46`, endReason: "cron_complete", tokens: 200, startedAt: 20, lastReply: "Neue Mail von …" },
      { title: "Mails · Nov 30 14:01", endReason: "cron_suppressed", tokens: 0, startedAt: 30, lastReply: "" },
      { title: "Briefing · Nov 30 4:44", endReason: "cron_complete", tokens: 50, startedAt: 5, lastReply: "Guten Morgen" },
    ]);
    expect(usage.Mails).toEqual({ runs: 3, skipped: 1, silent: 1, tokens: 500, lastAt: 30, lastEnd: "cron_suppressed" });
    expect(usage.Briefing.runs).toBe(1);
  });
});
