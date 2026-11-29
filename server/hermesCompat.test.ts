import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { PROBES, SCHEMA, checkAndNotify, readCompatState, runCompatCheck } from "./hermesCompat.js";

const home = () => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "hp-compat-"));
  fs.writeFileSync(path.join(h, "state.db"), "");
  return h;
};
const allColumns = async (_db: string, table: string) => SCHEMA[table];

describe("Hermes compatibility check", () => {
  it("is green when every route exists and the columns are there, and reads the version", async () => {
    const r = await runCompatCheck("http://x", {
      hermesHome: home(),
      fetchFn: async (url) => ({
        status: url.endsWith("/api/status") ? 200 : 401,
        json: async () => ({ version: "0.24.1" }),
      }),
      columns: allColumns,
    });
    expect(r).toEqual({ ok: true, version: "0.24.1", failures: [] });
    expect(PROBES.length).toBeGreaterThan(5);
  });

  it("names removed routes, network errors and missing columns", async () => {
    const r = await runCompatCheck("http://x", {
      hermesHome: home(),
      fetchFn: async (url) => {
        if (url.includes("/api/cron/jobs")) return { status: 404 };
        if (url.includes("/api/mcp/servers")) throw new Error("down");
        return { status: url.endsWith("/api/status") ? 200 : 401, json: async () => ({ version: "1" }) };
      },
      columns: async (_db, table) => (table === "messages" ? SCHEMA.messages.filter((c) => c !== "finish_reason") : SCHEMA[table]),
    });
    expect(r.ok).toBe(false);
    expect(r.failures).toEqual([
      "Route /api/cron/jobs antwortet 404",
      "Route /api/mcp/servers nicht erreichbar",
      "Tabelle messages: Spalte finish_reason fehlt",
    ]);
  });

  it("notifies once per distinct problem set and resets when healthy again", async () => {
    process.env.PUSH_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "hp-compat-state-"));
    const push = vi.fn().mockResolvedValue({ sent: 1, failed: 0, total: 1 });
    const bad = async (url: string) => ({ status: url.includes("/api/cron/jobs") ? 404 : url.endsWith("/api/status") ? 200 : 401, json: async () => ({ version: "2" }) });
    const good = async (url: string) => ({ status: url.endsWith("/api/status") ? 200 : 401, json: async () => ({ version: "2" }) });
    const base = { hermesHome: home(), columns: allColumns, push };
    await checkAndNotify("http://x", { ...base, fetchFn: bad });
    await checkAndNotify("http://x", { ...base, fetchFn: bad });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][0].body).toContain("/api/cron/jobs");
    await checkAndNotify("http://x", { ...base, fetchFn: good });
    expect(readCompatState()?.ok).toBe(true);
    await checkAndNotify("http://x", { ...base, fetchFn: bad });
    expect(push).toHaveBeenCalledTimes(2);
  });
});
