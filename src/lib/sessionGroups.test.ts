import { describe, expect, it } from "vitest";
import type { HermesSessionSummary } from "../../shared/types";
import { groupSessionsByDay } from "./sessionGroups";

describe("session groups", () => {
  it("groups by day, newest first, and drops empty groups", () => {
    const now = new Date(2026, 10, 29, 12, 0, 0).getTime();
    const at = (daysAgo: number, hour = 9) => new Date(2026, 10, 29 - daysAgo, hour, 0, 0).getTime();
    const sessions = [
      { id: "old", last_active: at(20) },
      { id: "today-early", last_active: at(0, 8) },
      { id: "yday", last_active: at(1) },
      { id: "today-late", last_active: at(0, 11) },
      { id: "week", last_active: at(4) },
    ] as unknown as HermesSessionSummary[];
    const groups = groupSessionsByDay(sessions, now);
    expect(groups.map((g) => g.label)).toEqual(["Heute", "Gestern", "Diese Woche", "Älter"]);
    expect(groups[0].items.map((s) => s.id)).toEqual(["today-late", "today-early"]);
    expect(groupSessionsByDay(sessions.slice(0, 1), now).map((g) => g.label)).toEqual(["Älter"]);
  });
});
