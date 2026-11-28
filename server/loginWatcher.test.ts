import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { evaluateLogin, parseWatchSpecs, runLoginWatchOnce, type LoginWatchSpec } from "./loginWatcher.js";

const spec: LoginWatchSpec = { cdp: 9223, host: "amazon.de", cookies: ["at-acbde"], label: "Amazon", bot: "mia" };
const NOW = 1_800_000_000;
const day = 86_400;

describe("login watcher", () => {
  it("evaluates cookie state", () => {
    expect(evaluateLogin([], spec, NOW).state).toBe("missing");
    expect(evaluateLogin([{ name: "at-acbde", domain: ".amazon.de", expires: NOW + 30 * day }], spec, NOW).state).toBe("ok");
    expect(evaluateLogin([{ name: "at-acbde", domain: ".amazon.de", expires: NOW + day }], spec, NOW)).toEqual({
      state: "expiring",
      days: 1,
    });
    expect(evaluateLogin([{ name: "at-acbde", domain: ".amazon.de", expires: NOW - 5 }], spec, NOW).state).toBe("missing");
    expect(evaluateLogin([{ name: "at-acbde", domain: ".amazon.com", expires: NOW + 30 * day }], spec, NOW).state).toBe("missing");
    expect(evaluateLogin([{ name: "at-acbde", domain: ".amazon.de", expires: -1 }], spec, NOW).state).toBe("ok");
  });
  it("parses specs defensively", () => {
    expect(parseWatchSpecs(undefined)).toEqual([]);
    expect(parseWatchSpecs("kaputt")).toEqual([]);
    expect(parseWatchSpecs(JSON.stringify([spec, { nope: 1 }]))).toHaveLength(1);
  });
  it("pushes once for a missing login and stays quiet afterwards", async () => {
    process.env.PUSH_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "hp-lw-"));
    const push = vi.fn().mockResolvedValue({ sent: 1, failed: 0, total: 1 });
    const deps = { read: async () => [], push, now: () => NOW * 1000 };
    await runLoginWatchOnce([spec], deps);
    await runLoginWatchOnce([spec], deps);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][0].body).not.toMatch(/at-acbde/);
  });
});
