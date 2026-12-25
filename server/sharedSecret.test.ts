// @vitest-environment node
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { createHermesPocketServer } from "./index.js";
import { isOwnSecretName, shareTargets } from "./sharedSecret.js";

const env: Record<string, Record<string, string>> = {};
let failing = "";
let upstream: http.Server;
let bff: http.Server;
let url: string;
const before = { home: process.env.HERMES_HOME, push: process.env.PUSH_DATA_DIR };

beforeAll(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hp-share-"));
  for (const n of ["lea", "mia", "emma"]) fs.mkdirSync(path.join(home, "profiles", n), { recursive: true });
  fs.writeFileSync(path.join(home, "profiles", "emma", "profile.yaml"), "ui_meta:\n  hermes-pocket:\n    private: true\n");
  process.env.HERMES_HOME = home;
  process.env.PUSH_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "hp-share-push-"));
  upstream = http.createServer((req, res) => {
    const u = new URL(req.url || "/", "http://x");
    const profile = u.searchParams.get("profile") || "default";
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const json = (status: number, data: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
      if (u.pathname === "/api/env" && req.method === "PUT") {
        if (profile === failing) return json(500, {});
        const { key, value } = JSON.parse(body);
        (env[profile] ??= {})[key] = value;
        return json(200, { ok: true });
      }
      if (u.pathname === "/api/env") return json(200, { OPENAI_API_KEY: { custom: false }, COCKPIT_PIN: { custom: true } });
      json(200, {});
    });
  });
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
  bff = createHermesPocketServer({ port: 0, host: "127.0.0.1", hermesBaseUrl: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}` } as never);
  await new Promise<void>((r) => bff.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(bff.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await Promise.all([bff, upstream].map((s) => new Promise((r) => s.close(r))));
  for (const [k, v] of [["HERMES_HOME", before.home], ["PUSH_DATA_DIR", before.push]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});
beforeEach(() => {
  for (const k of Object.keys(env)) delete env[k];
  failing = "";
});
const put = async (profile: string, key: string, shared: boolean) =>
  (await fetch(`${url}/api/pocket/secret?profile=${profile}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile, key, value: "0000", shared }),
  })).json() as Promise<{ sharedWith: string[]; shareFailed: string[] }>;

it("gives a login to every bot except private ones", async () => {
  expect(await put("lea", "COCKPIT_PIN", true)).toMatchObject({ sharedWith: ["default", "mia"], shareFailed: [] });
  expect(Object.keys(env).sort()).toEqual(["default", "lea", "mia"]);
});
it("keeps names Hermes itself reads, unshared values and those of a private bot where they are", async () => {
  await put("lea", "OPENAI_API_KEY", true);
  await put("lea", "COCKPIT_PIN", false);
  expect(Object.keys(env)).toEqual(["lea"]);
  await put("emma", "COCKPIT_PIN", true);
  expect(Object.keys(env).sort()).toEqual(["emma", "lea"]);
});
it("still saves for the asking bot when another one fails, and says which", async () => {
  failing = "mia";
  expect(await put("lea", "COCKPIT_PIN", true)).toMatchObject({ ok: true, sharedWith: ["default"], shareFailed: ["mia"] });
});
it("tolerates a missing profiles folder and an odd answer", () => {
  expect(shareTargets("lea", () => false, path.join(os.tmpdir(), "hp-none-share"))).toEqual(["default"]);
  expect([null, [], { A: 1 }].map((v) => isOwnSecretName(v, "A"))).toEqual([false, false, false]);
});
