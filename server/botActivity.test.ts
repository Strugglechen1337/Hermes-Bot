import { describe, expect, it } from "vitest";
import { classifyWork, dbPathForProfile, isWorking, readBotActivity, routineNameFrom } from "./botActivity.js";

describe("bot activity", () => {
  it("marks a bot as working only when its newest row is recent, skips private and unsafe names", async () => {
    const now = 1_800_000_000_000;
    const row = (secondsAgo: number, source = "local", lastUser = "Hallo") => ({
      seconds: now / 1000 - secondsAgo,
      source,
      lastUser,
    });
    const newest: Record<string, ReturnType<typeof row> | null> = {
      "/h/profiles/mia/state.db": row(10),
      "/h/profiles/nina/state.db": row(600),
      "/h/state.db": null,
      "/h/profiles/geheim/state.db": row(0),
    };
    const out = await readBotActivity(["mia", "nina", "default", "geheim", "../etc", "mia"], {
      hermesHome: "/h",
      nowMs: now,
      isPrivate: (n) => n === "geheim",
      query: async (p) => newest[p.replace(/\\/g, "/")] ?? null,
    });
    expect(Object.keys(out).sort()).toEqual(["default", "mia", "nina"]);
    expect(out.mia.working).toBe(true);
    expect(out.mia.kind).toBe("user");
    expect(out.nina.kind).toBeUndefined();
    expect(out.nina.working).toBe(false);
    expect(out.default).toEqual({ working: false, lastMs: null });
  });
  it("finds the default profile db at the home root", () => {
    expect(dbPathForProfile("/h", "default").replace(/\\/g, "/")).toBe("/h/state.db");
  });

  it("tells apart work for the user, for a teammate bot and routines", () => {
    expect(classifyWork("local", "Such mir bitte Kopfhörer")).toEqual({ kind: "user" });
    expect(classifyWork("local", "Message from 🤖 Nina (@nina-recherche): Preise bitte")).toEqual({
      kind: "bot",
      from: "nina-recherche",
    });
    expect(classifyWork("cron", "irgendwas")).toEqual({ kind: "routine" });
    expect(classifyWork("cron", "[IMPORTANT: You are running as a scheduled cron job", "Mika: Wichtige Mails melden · Nov 29 13:00")).toEqual({
      kind: "routine",
      routine: "Mika: Wichtige Mails melden",
    });
    expect(classifyWork("local", "Cronjob Response: Zählerstände Sonntag\n(job_id: 75a0)")).toEqual({
      kind: "routine",
      routine: "Zählerstände Sonntag",
    });
    expect(routineNameFrom("Kritische IT-Lücken – Warnung · Nov 29 08:00", "")).toBe("Kritische IT-Lücken – Warnung");
    expect(routineNameFrom(undefined, "")).toBeUndefined();
    expect(classifyWork("local", "[IMPORTANT: You are running as a scheduled cron job. DELIVERY: ...")).toEqual({
      kind: "routine",
    });
  });

  it("stops right after the final answer and tolerates long tool steps", () => {
    const base = { seconds: 0, source: "local", lastUser: "x" };
    expect(isWorking({ ...base, role: "assistant", finishReason: "stop" }, 2_000)).toBe(false);
    expect(isWorking({ ...base, role: "assistant", finishReason: "tool_calls" }, 100_000)).toBe(true);
    expect(isWorking({ ...base, role: "tool" }, 150_000)).toBe(true);
    expect(isWorking({ ...base, role: "tool" }, 200_000)).toBe(false);
    expect(isWorking({ ...base, role: "user" }, 90_000)).toBe(true);
    expect(isWorking({ ...base, role: "user" }, 130_000)).toBe(false);
    expect(isWorking({ ...base }, 30_000)).toBe(true);
    expect(isWorking({ ...base }, 50_000)).toBe(false);
  });
});
