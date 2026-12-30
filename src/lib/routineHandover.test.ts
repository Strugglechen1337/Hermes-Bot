import { describe, expect, it } from "vitest";
import type { HermesChatMessage } from "../../shared/types";
import { compactForCache } from "./chatCache";
import { normalizeMessages } from "./hermesApi";
import { hideUnfinishedTags, isRoutineHandover, isRoutineHandoverHidden } from "./routineHandover";

const NOW = 1_800_000_000_000;
const PAGE = "[POCKET_PAGE: news-1 | News | Heute]";
const row = (role: string, content: string, extra: object = {}) =>
  ({ role, content, timestamp: NOW, ...extra }) as unknown as HermesChatMessage;
const raw = (extra: object = {}) => row("user", `[Cronjob "News" output — scheduled job, not the user.]\n\nText ${PAGE}`, extra);
const hidden = (...rows: HermesChatMessage[]) => isRoutineHandoverHidden(rows, 0, NOW);

describe("routine handover", () => {
  it("recognises only Hermes' handover", () => {
    expect(isRoutineHandover(raw())).toBe(true);
    expect(isRoutineHandover(row("user", "Was macht der Cronjob?"))).toBe(false);
    expect(isRoutineHandover(row("assistant", raw().content))).toBe(false);
  });

  it("stays hidden while the bot works on it, streams, or stays silent", () => {
    expect(hidden(raw())).toBe(true);
    expect(hidden(raw(), row("assistant", ""), row("tool", "x"))).toBe(true);
    expect(hidden(raw(), row("assistant", "Dein", { streaming: true }))).toBe(true);
    expect(hidden(raw(), row("assistant", "[SILENT]"))).toBe(true);
    expect(hidden(raw(), row("assistant", `Fertig ${PAGE}`))).toBe(true);
  });

  it("is shown when its page would be lost otherwise", () => {
    expect(hidden(raw(), row("assistant", "Fertig"))).toBe(false);
    expect(hidden(raw(), row("assistant", "", { error: "Limit" }))).toBe(false);
    expect(hidden(raw(), row("user", "Hi"))).toBe(false);
    expect(hidden(raw({ timestamp: NOW - 6 * 60_000 }))).toBe(false);
  });

  it("leaves unfinished tags out of a streaming answer", () => {
    expect(hideUnfinishedTags("Hallo [POCKET_PAGE: news-1 | Ne")).toBe("Hallo ");
    expect(hideUnfinishedTags("Hallo [")).toBe("Hallo ");
    expect(hideUnfinishedTags("[SILE")).toBe("");
    expect(hideUnfinishedTags("[SILENT]")).toBe("");
    expect(hideUnfinishedTags("NO_RE")).toBe("");
    expect(hideUnfinishedTags(`Hallo ${PAGE}`)).toBe(`Hallo ${PAGE}`);
    expect(hideUnfinishedTags("Siehe [Quelle](https://a.de)")).toBe("Siehe [Quelle](https://a.de)");
  });

  it("stays hidden when Hermes hid the silent answer and the next turn follows", () => {
    const rows = normalizeMessages([
      { id: 1, role: "user", content: raw().content, display_kind: "internal_notification", timestamp: NOW },
      { id: 2, role: "assistant", content: "[SILENT]", display_kind: "hidden", timestamp: NOW },
      { id: 3, role: "user", content: "Hi", timestamp: NOW },
    ]);
    expect(rows.map((r) => r.id)).toEqual([1, 3]);
    expect(isRoutineHandoverHidden(rows, 0, NOW)).toBe(true);
    expect(isRoutineHandoverHidden(compactForCache(rows), 0, NOW)).toBe(true);
  });
});
