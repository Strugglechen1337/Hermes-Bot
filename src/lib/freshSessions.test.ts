import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HermesProfile } from "../../shared/types";

const calls: { method: string; params: Record<string, unknown> }[] = [];
let counter = 0;
vi.mock("./hermesWs", () => ({
  hermesWs: {
    call: vi.fn(async (method: string, params: Record<string, unknown>) => {
      calls.push({ method, params });
      return method === "session.create" ? { session_id: `new-${++counter}` } : {};
    }),
  },
}));
vi.mock("./hermesApi", () => ({
  fetchSessions: vi.fn(async () => [{ id: "old-1", title: "Bot Chat", source: "local", last_active: 1 }]),
  renameSession: vi.fn(async () => undefined),
  fetchBotActivity: vi.fn(async () => ({ mia: { working: true, lastMs: 1 } })),
}));

import { startFreshSessionsForAll } from "./freshSessions";

const profiles = [
  { name: "mia", display_name: "Mia" },
  { name: "nina", display_name: "Nina" },
  { name: "geheim", display_name: "Geheim" },
] as unknown as HermesProfile[];

describe("fresh sessions for all bots", () => {
  beforeEach(() => {
    calls.length = 0;
    counter = 0;
  });
  it("skips working bots, archives the old chat, creates a new canonical chat and respects private bots", async () => {
    const r = await startFreshSessionsForAll(profiles, (p) => p.name === "geheim");
    expect(r.skippedBusy).toEqual(["Mia"]);
    expect(r.started).toEqual(["Nina", "Geheim"]);
    const creates = calls.filter((c) => c.method === "session.create");
    expect(creates.map((c) => [c.params.profile, c.params.title])).toEqual([
      ["nina", "Bot Chat"],
      ["geheim", "Privater Chat"],
    ]);
    expect(calls.some((c) => c.method === "session.title" && c.params.session_id === "old-1")).toBe(true);
    expect(
      calls.some(
        (c) => c.method === "session.title" && c.params.session_id === "new-1" && c.params.title === "Bot Chat"
      )
    ).toBe(true);
    expect(
      calls.some(
        (c) => c.method === "session.title" && c.params.session_id === "new-2" && c.params.title === "Privater Chat"
      )
    ).toBe(true);
  });
});
