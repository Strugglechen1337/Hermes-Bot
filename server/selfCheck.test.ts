import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { checkBotChats } from "./selfCheck.js";
import { recordCrash, reportPreviousCrash, sanitizeErrorMessage } from "./crashReport.js";

function fakeHome(names: string[]): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hp-home-"));
  for (const n of names) {
    fs.mkdirSync(path.join(home, "profiles", n), { recursive: true });
    fs.writeFileSync(path.join(home, "profiles", n, "state.db"), "");
  }
  return home;
}

describe("self-check", () => {
  it("flags bots without or with duplicate main chats and unreadable databases", async () => {
    const home = fakeHome(["mia", "nina", "emma", "kaputt"]);
    const answers: Record<string, string | Error> = {
      mia: "Bot Chat|1",
      nina: "",
      emma: "Bot Chat|2\nPrivater Chat|1",
      kaputt: new Error("locked"),
    };
    const res = await checkBotChats(home, async (db) => {
      const a = answers[path.basename(path.dirname(db))];
      if (a instanceof Error) throw a;
      return a;
    });
    const by = Object.fromEntries(res.map((r) => [r.name.replace("Chat ", ""), r.status]));
    expect(by.Mia).toBe("ok");
    expect(by.Nina).toBe("warn");
    expect(by.Emma).toBe("warn");
    expect(by.Kaputt).toBe("fail");
  });
});

describe("crash report", () => {
  it("strips paths from messages, pushes once after a restart and ignores old crashes", async () => {
    expect(sanitizeErrorMessage(new Error("ENOENT /home/user/.hermes/x.db failed"))).toBe("Error: ENOENT <pfad> failed");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-crash-"));
    const push = vi.fn().mockResolvedValue({ sent: 1, failed: 0, total: 1 });
    expect(await reportPreviousCrash({ dir, push })).toBe(false);
    recordCrash(new Error("boom"), dir, 1000);
    expect(await reportPreviousCrash({ dir, push, now: 2000 })).toBe(true);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][0].body).toContain("boom");
    expect(await reportPreviousCrash({ dir, push, now: 3000 })).toBe(false);
    recordCrash(new Error("alt"), dir, 1000);
    expect(await reportPreviousCrash({ dir, push, now: 1000 + 7 * 3600 * 1000 })).toBe(false);
    expect(push).toHaveBeenCalledTimes(1);
  });
});
