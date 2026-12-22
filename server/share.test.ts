import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => ({ dispatch: vi.fn(async () => ({ sent: 1, failed: 0, total: 1 })) }));
vi.mock("./push.js", async (original) => ({
  ...(await original<typeof import("./push.js")>()),
  dispatchPushNotification: push.dispatch,
}));

import { buildShareMessage, enqueueShare, handlePocketShareRoute, shareArgs, type ShareRunner } from "./share.js";
import { getOrCreateShortcutToken } from "./shortcuts.js";

const saved = { data: process.env.PUSH_DATA_DIR, home: process.env.HERMES_HOME };
let dir = "";

function restore(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-share-test-"));
  process.env.PUSH_DATA_DIR = path.join(dir, "data");
  process.env.HERMES_HOME = dir;
  const profile = (name: string, yaml: string) => {
    fs.mkdirSync(path.join(dir, "profiles", name), { recursive: true });
    fs.writeFileSync(path.join(dir, "profiles", name, "state.db"), "");
    fs.writeFileSync(path.join(dir, "profiles", name, "profile.yaml"), yaml);
  };
  profile("cook-bot", "ui_meta:\n  hermes-bots:\n    title: Koch\n");
  profile("secret-bot", "ui_meta:\n  hermes-bots:\n    title: Geheim\n  hermes-pocket:\n    private: true\n");
  push.dispatch.mockClear();
});

afterEach(() => {
  restore("PUSH_DATA_DIR", saved.data);
  restore("HERMES_HOME", saved.home);
  fs.rmSync(dir, { recursive: true, force: true });
});

const okRun = () => vi.fn<ShareRunner>(async () => ({ ok: true, refused: false }));

async function call(body: unknown, { run = okRun(), auth = `Bearer ${getOrCreateShortcutToken()}`, method = "POST" } = {}) {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  const req = Object.assign(Readable.from([Buffer.from(raw)]), { method, headers: { authorization: auth } });
  let status = 0;
  let text = "";
  const res = { writeHead: (s: number) => void (status = s), end: (t: string) => void (text = t) };
  await handlePocketShareRoute(req as unknown as IncomingMessage, res as unknown as ServerResponse, run);
  return { status, text, run };
}

describe("sharing from other apps", () => {
  it("accepts the shown name and hands note and link to the bot", async () => {
    const r = await call({ bot: " koch ", text: "https://example.com/reel/1", note: "Merk dir das Rezept" });
    expect(r).toMatchObject({ status: 202, text: "An Koch geschickt." });
    await vi.waitFor(() => expect(r.run).toHaveBeenCalledOnce());
    expect(r.run.mock.calls[0]).toEqual(["cook-bot", null, "Merk dir das Rezept\n\nhttps://example.com/reel/1"]);
  });

  it("answers before the bot is done", async () => {
    let finish = () => {};
    const run = vi.fn<ShareRunner>(() => new Promise((r) => (finish = () => r({ ok: true, refused: false }))));
    expect((await call({ bot: "cook-bot", text: "x" }, { run })).status).toBe(202);
    await vi.waitFor(() => expect(run).toHaveBeenCalled());
    finish();
  });

  it.each([
    ["wrong token", { bot: "Koch", text: "x" }, { auth: "Bearer nope" }, 401],
    ["wrong method", { bot: "Koch", text: "x" }, { method: "GET" }, 405],
    ["private bot by id", { bot: "secret-bot", text: "x" }, {}, 404],
    ["private bot by name", { bot: "Geheim", text: "x" }, {}, 404],
    ["unknown bot", { bot: "../etc", text: "x" }, {}, 404],
    ["no bot", { text: "x" }, {}, 404],
    ["nothing shared", { bot: "Koch", text: "  " }, {}, 400],
    ["broken JSON", "{", {}, 400],
    ["too long", { bot: "Koch", text: "x".repeat(8001) }, {}, 413],
    ["far too long", { bot: "Koch", text: "x".repeat(40_000) }, {}, 413],
  ])("refuses: %s", async (_name, body, opts, status) => {
    const r = await call(body, opts);
    expect(r.status).toBe(status);
    expect(r.run).not.toHaveBeenCalled();
  });

  it("never puts the shared text into the command line", () => {
    expect(shareArgs("abc")).toEqual(["chat", "-Q", "--query-file", "-", "--resume", "abc"]);
    expect(shareArgs(null)).toContain("--create-if-missing");
    expect(buildShareMessage("link", "")).toBe("Das habe ich gerade mit dir geteilt:\n\nlink");
  });
});

describe("share queue", () => {
  const bot = { id: "cook-bot", name: "Koch" };

  it("runs one after the other and limits what waits", async () => {
    let running = 0;
    let most = 0;
    const order: string[] = [];
    const run: ShareRunner = async (_b, _s, text) => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 1));
      order.push(text);
      running -= 1;
      return { ok: true, refused: false };
    };
    const jobs = Array.from({ length: 10 }, (_, i) => enqueueShare(bot, String(i), run));
    expect(enqueueShare(bot, "too much", run)).toBeNull();
    await Promise.all(jobs);
    expect(most).toBe(1);
    expect(order).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]);
    expect(enqueueShare(bot, "again", run)).not.toBeNull();
  });

  it("tries again while the chat is taken and stays silent when it works", async () => {
    const run = vi.fn<ShareRunner>().mockResolvedValueOnce({ ok: false, refused: true }).mockResolvedValue({ ok: true, refused: false });
    await enqueueShare(bot, "x", run, [1, 1]);
    expect(run).toHaveBeenCalledTimes(2);
    expect(push.dispatch).not.toHaveBeenCalled();
  });

  it("reports content that never arrived", async () => {
    const run = vi.fn<ShareRunner>(async () => ({ ok: false, refused: true }));
    await enqueueShare(bot, "x", run, [1]);
    expect(run).toHaveBeenCalledTimes(2);
    expect(push.dispatch).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("nicht angekommen") }));
  });

  it("does not send twice when the bot failed on the way", async () => {
    const run = vi.fn<ShareRunner>(async () => ({ ok: false, refused: false }));
    await enqueueShare(bot, "x", run, [1]);
    expect(run).toHaveBeenCalledOnce();
    expect(push.dispatch).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("schiefgegangen") }));
  });
});
