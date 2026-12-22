// @vitest-environment node
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { createHermesPocketServer } from "./index.js";

/**
 * Calls every `/api/pocket/*` route without a valid login. The routes are read from the server's own source, so a
 * new one is covered without touching this file. Everything runs against throw-away folders and a fake gateway.
 */

/** Reachable without a login on purpose. Think twice before adding something here. */
const PUBLIC_ROUTES = new Set(["/api/pocket/health"]);

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/** Passes the input checks some routes make before the gateway decides about the login. */
const BODY = JSON.stringify({ profile: "probe", key: "PROBE_KEY", value: "x", private: true, fallback_providers: [] });

export function discoverRoutes(dir: string): string[] {
  const routes = new Set<string>();
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
    const source = fs.readFileSync(path.join(dir, file), "utf8");
    for (const m of source.matchAll(/pathname\s*[!=]==?\s*["'](\/api\/pocket\/[^"']+)["']/g)) routes.add(m[1]);
    for (const m of source.matchAll(/pathname\.startsWith\(\s*["'](\/api\/pocket\/[^"']+)["']/g)) {
      routes.add(m[1].endsWith("/") ? `${m[1]}probe1234` : m[1]);
    }
  }
  return [...routes].sort();
}

const routes = discoverRoutes(path.resolve(process.cwd(), "server"));

describe("login on every server route", () => {
  let root: string;
  let gateway: http.Server;
  let bff: http.Server;
  let base: string;
  /** Requests the gateway would have carried out. */
  let accepted: string[] = [];

  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "hp-route-auth-"));
    vi.stubEnv("HOME", root);
    vi.stubEnv("USERPROFILE", root);
    vi.stubEnv("HERMES_HOME", path.join(root, "hermes"));
    vi.stubEnv("PUSH_DATA_DIR", path.join(root, "data"));
    vi.stubEnv("HERMES_POCKET_SHARED_DIR", path.join(root, "shared"));
    vi.stubEnv("HERMES_POCKET_BACKUP_DIR", path.join(root, "backup"));
    vi.stubEnv("HERMES_POCKET_BROWSER_ENV", path.join(root, "browser.env"));
    vi.stubEnv("HERMES_BIN", path.join(root, "no-such-hermes"));
    gateway = http.createServer((req, res) => {
      req.resume();
      const ok = req.headers.cookie === "hermes_access=valid";
      if (ok) accepted.push(`${req.method} ${req.url}`);
      res.writeHead(ok ? 200 : 401, { "Content-Type": "application/json" });
      res.end(JSON.stringify(ok ? { user_id: "u1", display_name: "Tester" } : { error: "unauthorized" }));
    });
    await new Promise<void>((r) => gateway.listen(0, "127.0.0.1", r));
    bff = createHermesPocketServer({
      hermesBaseUrl: `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`,
      host: "127.0.0.1",
      port: 0,
      cookieSecure: "auto",
      staticDir: path.join(root, "dist"),
    });
    await new Promise<void>((r) => bff.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(bff.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    bff.closeAllConnections();
    gateway.closeAllConnections();
    await new Promise((r) => bff.close(r));
    await new Promise((r) => gateway.close(r));
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function call(method: string, route: string, headers: Record<string, string>): Promise<number> {
    const res = await fetch(`${base}${route}?profile=probe`, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: method === "GET" ? undefined : BODY,
      redirect: "manual",
    });
    await res.arrayBuffer();
    return res.status;
  }

  it("finds the routes in the source", () => {
    expect(routes.length).toBeGreaterThan(45);
    for (const known of ["/api/pocket/media", "/api/pocket/board", "/api/pocket/push/notify", "/api/pocket/checklists/probe1234"]) {
      expect(routes).toContain(known);
    }
  });

  const visitors: Array<[string, Record<string, string>]> = [
    ["no login", {}],
    ["an expired login", { Cookie: "hermes_access=expired" }],
    ["made-up tokens", { Authorization: `Bearer ${"a".repeat(64)}`, "X-Pocket-Push-Token": "a".repeat(64) }],
  ];
  for (const [who, headers] of visitors) {
    it(`refuses every route with ${who}`, async () => {
      const problems: string[] = [];
      for (const route of routes) {
        if (PUBLIC_ROUTES.has(route)) continue;
        const statuses = await Promise.all(METHODS.map((m) => call(m, route, headers)));
        // 401 = login needed, 405 = method unknown; anything else means the route went on without a login
        METHODS.forEach((m, i) => {
          if (statuses[i] !== 401 && statuses[i] !== 405) problems.push(`${m} ${route} -> ${statuses[i]}`);
        });
        if (!statuses.includes(401)) problems.push(`${route} never asks for a login (${statuses.join(", ")})`);
      }
      expect(problems).toEqual([]);
    });
  }

  it("refuses changes sent from another website, even with a valid login", async () => {
    accepted = [];
    const problems: string[] = [];
    const headers = { Cookie: "hermes_access=valid", Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" };
    // Hundreds of requests: the routes are asked side by side, or a busy computer runs into the time limit.
    await Promise.all([...routes].filter((route) => !PUBLIC_ROUTES.has(route)).map(async (route) => {
      for (const method of METHODS.slice(1)) {
        const status = await call(method, route, headers);
        if (![401, 403, 404, 405].includes(status)) problems.push(`${method} ${route} -> ${status}`);
      }
    }));
    expect(problems).toEqual([]);
    expect(accepted.filter((line) => !line.startsWith("GET "))).toEqual([]);
  }, 15_000);

  it("passes the gateway's refusal through and hides gateway paths that are not allowed", async () => {
    expect(await call("GET", "/api/profiles", {})).toBe(401);
    expect(await call("DELETE", "/api/profiles/probe", {})).toBe(401);
    expect(await call("GET", "/api/env", { Cookie: "hermes_access=valid" })).toBe(404);
  });

  it("refuses the live browser and the WebSocket without a login", async () => {
    expect(await call("GET", "/desk/9223/", {})).toBe(401);
    for (const route of ["/desk/9223/websockify", "/api/ws"]) {
      for (const headers of [{}, { Cookie: "hermes_access=expired" }]) {
        const outcome = await new Promise<string>((resolve) => {
          const ws = new WebSocket(`${base.replace("http", "ws")}${route}`, { headers });
          ws.on("open", () => { ws.terminate(); resolve("open"); });
          ws.on("unexpected-response", (_req, res) => { res.resume(); resolve(String(res.statusCode)); });
          ws.on("error", (err) => resolve(`error: ${err.message}`));
        });
        expect(outcome, route).toBe("401");
      }
    }
  });
});
