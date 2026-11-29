import { describe, expect, it } from "vitest";
import { dbPathForProfile, readBotActivity } from "./botActivity.js";

describe("bot activity", () => {
  it("marks a bot as working only when its newest row is recent, skips private and unsafe names", async () => {
    const now = 1_800_000_000_000;
    const newest: Record<string, number | null> = {
      "/h/profiles/mia/state.db": now / 1000 - 10,
      "/h/profiles/nina/state.db": now / 1000 - 600,
      "/h/state.db": null,
      "/h/profiles/geheim/state.db": now / 1000,
    };
    const out = await readBotActivity(["mia", "nina", "default", "geheim", "../etc", "mia"], {
      hermesHome: "/h",
      nowMs: now,
      isPrivate: (n) => n === "geheim",
      query: async (p) => newest[p.replace(/\\/g, "/")] ?? null,
    });
    expect(Object.keys(out).sort()).toEqual(["default", "mia", "nina"]);
    expect(out.mia.working).toBe(true);
    expect(out.nina.working).toBe(false);
    expect(out.default).toEqual({ working: false, lastMs: null });
  });
  it("finds the default profile db at the home root", () => {
    expect(dbPathForProfile("/h", "default").replace(/\\/g, "/")).toBe("/h/state.db");
  });
});
