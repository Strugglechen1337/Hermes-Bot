import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readUsage } from "./usageStats.js";

describe("usage per bot", () => {
  it("sums per bot, sorts by tokens and hides private bots in one nameless row", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "hp-usage-"));
    for (const n of ["mia", "nina", "geheim", "emma"]) {
      fs.mkdirSync(path.join(home, "profiles", n), { recursive: true });
      fs.writeFileSync(path.join(home, "profiles", n, "state.db"), "");
    }
    fs.writeFileSync(path.join(home, "state.db"), "");
    const data: Record<string, { sessions: number; inp: number; out: number; cost: number }> = {
      mia: { sessions: 5, inp: 1000, out: 500, cost: 0.126 },
      nina: { sessions: 2, inp: 40000, out: 9000, cost: 0 },
      geheim: { sessions: 1, inp: 100, out: 50, cost: 0.5 },
      emma: { sessions: 3, inp: 200, out: 100, cost: 0.25 },
    };
    const rows = await readUsage(7, {
      hermesHome: home,
      isPrivate: (n) => n === "geheim" || n === "emma",
      query: async (db) => data[path.basename(path.dirname(db))] ?? null,
    });
    expect(rows.map((r) => r.profile)).toEqual(["nina", "mia", ""]);
    expect(rows[1]).toMatchObject({ inputTokens: 1000, outputTokens: 500, costUsd: 0.13, sessions: 5 });
    expect(rows[2]).toMatchObject({ label: "Private Bots", private: true, sessions: 4, inputTokens: 300, outputTokens: 150, costUsd: 0.75 });
  });
});
