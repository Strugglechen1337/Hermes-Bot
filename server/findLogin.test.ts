// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { onePasswordReady } from "./onePassword.js";

const windows = process.platform === "win32";
const python = windows ? "python" : "python3";
const setup = (token = "") => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hp-find-"));
  const home = path.join(root, ".hermes");
  const bin = path.join(root, "bin");
  fs.mkdirSync(path.join(home, "profiles", "lea"), { recursive: true });
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(home, ".env"), token ? `OP_SERVICE_ACCOUNT_TOKEN=${token}\n` : "");
  fs.mkdirSync(path.join(home, "profiles", "privat"));
  fs.writeFileSync(path.join(home, "profiles", "privat", ".env"), "");
  fs.writeFileSync(path.join(home, "profiles", "lea", ".env"), (token ? `OP_SERVICE_ACCOUNT_TOKEN=${token}\n` : "") + 'BRAVE_API_KEY=k\nNOVA_COCKPIT_PIN="00\\"11"\n');
  // Stands in for 1Password's program and counts how often it is asked.
  fs.writeFileSync(path.join(bin, "op"), `#!/usr/bin/env python3
import json, os, sys
open(os.path.join(os.path.dirname(__file__), "calls"), "a").write(" ".join(sys.argv[1:]) + "\\n")
assert os.environ["OP_SERVICE_ACCOUNT_TOKEN"].startswith("ops_")
if sys.argv[2] == "list":
    print(json.dumps([{"id": "i1", "title": "NAS  Keller ", "vault": {"id": "v1"}}, {"id": "i2", "title": "NAS Buero", "vault": {"id": "v1"}}, {"id": "i3", "title": "Router", "vault": {"id": "v1"}, "urls": [{"href": "http://fritz.box"}]}]))
else:
    assert sys.argv[4:6] == ["--vault", "v1"]
    print(json.dumps({"fields": [{"id": "username", "label": "Benutzername", "purpose": "USERNAME", "value": "alex"}, {"id": "password", "label": "Passwort", "purpose": "PASSWORD", "type": "CONCEALED", "value": "geheim-" + sys.argv[3]}]}))
`, { mode: 0o755 });
  const run = (...args: string[]) => {
    const r = spawnSync(python, [path.resolve("bin/find-login"), ...args], {
      encoding: "utf8",
      env: { ...process.env, HERMES_HOME: path.join(home, "profiles", "lea"), PATH: `${bin}${path.delimiter}${process.env.PATH}`, PYTHONUTF8: "1" },
    });
    return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
  };
  const calls = () => (fs.existsSync(path.join(bin, "calls")) ? fs.readFileSync(path.join(bin, "calls"), "utf8").trim().split("\n") : []);
  return { home, bin, run, calls };
};

describe("find-login", () => {
  it("finds what the user entered and shows the value only on request", () => {
    const { run } = setup();
    const list = run("Nova Cockpit");
    expect(list).toMatchObject({ code: 0 });
    expect(list.out).toContain("NOVA_COCKPIT_PIN");
    expect(list.out).not.toContain("00");
    expect(run("get", "NOVA_COCKPIT_PIN").out).toBe('00"11');
  });
  it("keeps a login for the bot it belongs to", () => {
    const { run, home } = setup();
    const owners = (o: object) => fs.writeFileSync(path.join(home, "pocket-login-owners.json"), JSON.stringify(o));
    owners({ "Nova Cockpit": "lena" });
    for (const args of [["nova cockpit pin"], ["get", "NOVA_COCKPIT_PIN"]]) {
      const r = run(...args);
      expect(r.code).toBe(5);
      expect(r.out).toContain("gehört zu @lena");
      expect(r.out).not.toContain("00");
    }
    expect(run("get", "BRAVE_API_KEY").out).toBe("k");
    owners({ "Nova Cockpit": "lea" });
    expect(run("get", "NOVA_COCKPIT_PIN").out).toBe('00"11');
  });
  it.skipIf(windows)("recognises such a login by its address in 1Password too", () => {
    const { run, home } = setup(`ops_${"x".repeat(30)}`);
    fs.writeFileSync(path.join(home, "pocket-login-owners.json"), JSON.stringify({ "fritz.box": "clara" }));
    expect(run("router").out).toContain("gehört zu @clara");
    expect(run("get", "Router", "passwort")).toMatchObject({ code: 5 });
    expect(run("get", "NAS Buero", "passwort").out).toBe("geheim-i2");
  });
  it("says what to do when there is nothing", () => {
    const r = setup().run("Waschmaschine");
    expect(r.code).toBe(3);
    expect(r.out).toContain("[SECRET_REQUEST:");
  });
  it.skipIf(windows)("looks into 1Password, remembers names only and asks again on request", () => {
    const { run, calls, home } = setup(`ops_${"x".repeat(30)}`);
    const list = run("router passwort");
    expect(list.out).toMatch(/1Password: Router \(Felder: Benutzername, Passwort\)/);
    expect(list.out).not.toContain("geheim");
    expect(run("get", "Router", "password").out).toBe("geheim-i3");
    expect(run("get", "Router", "pin").out).toBe("geheim-i3");
    expect(run("get", "Router", "username").out).toBe("alex");
    expect(calls().filter((c) => c.startsWith("item list"))).toHaveLength(1);
    run("--neu", "router");
    expect(calls().filter((c) => c.startsWith("item list"))).toHaveLength(2);
    expect(fs.readFileSync(path.join(home, "cache", "find-login.json"), "utf8")).not.toContain("geheim");
  });
  it.skipIf(windows)("does not reuse the list of an older token", () => {
    const { run, calls, home } = setup(`ops_${"x".repeat(30)}`);
    run("Router");
    fs.writeFileSync(path.join(home, "profiles", "lea", ".env"), `OP_SERVICE_ACCOUNT_TOKEN=ops_${"y".repeat(30)}\n`);
    expect(run("Router").code).toBe(0);
    expect(calls().filter((c) => c.startsWith("item list"))).toHaveLength(2);
  });
  it.skipIf(windows)("keeps 1Password away from a bot without its own token", () => {
    const { run, calls } = setup(`ops_${"x".repeat(30)}`);
    expect(run("--bot", "privat", "Router").code).toBe(3);
    expect(run("--bot", "privat", "get", "Router", "password")).toMatchObject({ code: 3, out: "" });
    expect(calls()).toEqual([]);
  });
  it.skipIf(windows)("never hands out the login of a merely similar service", () => {
    const { run } = setup(`ops_${"x".repeat(30)}`);
    expect(run("get", "NAS", "password")).toMatchObject({ code: 3, out: "" });
    expect(run("get", "Router Garage", "password")).toMatchObject({ code: 3, out: "" });
    expect(run("get", "NAS Keller", "password").out).toBe("geheim-i1");
    expect(run("get", "OP_SERVICE_ACCOUNT_TOKEN").out).toBe("");
  });
});

it("knows when 1Password is connected", () => {
  const { home, bin } = setup(`ops_${"x".repeat(30)}`);
  expect(onePasswordReady(home, [bin])).toBe(true);
  expect(onePasswordReady(home, [home])).toBe(false);
  expect(onePasswordReady(setup().home, [bin])).toBe(false);
});
