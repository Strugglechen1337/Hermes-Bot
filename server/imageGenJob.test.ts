import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Done = (err: Error | null, stdout: string) => void;
const runs = vi.hoisted(() => [] as { args: string[]; done: Done }[]);
vi.mock("node:child_process", async (original) => ({
  ...(await original<object>()),
  execFile: (_bin: string, args: string[], _options: object, done: Done) => void runs.push({ args, done }),
}));

const push = vi.hoisted(() => ({ sent: [] as Record<string, string>[], active: true, privateBots: [] as string[] }));
vi.mock("./push.js", async (original) => ({
  ...(await original<object>()),
  verifyHermesSession: async () => true,
  hasActivePushSubscriptions: () => push.active,
  isBotPrivateOnServer: (bot: string) => push.privateBots.includes(bot),
  dispatchPushNotification: async (payload: Record<string, string>) => {
    push.sent.push(payload);
    return { sent: 1, failed: 0, total: 1 };
  },
}));

import { findImageFile, getImageDir, handlePocketImageGenRoute, isInsideHermesHome, startImageJob } from "./imageGen.js";

/** Calls the route like the app does. */
async function withRoute(run: (call: (query: string, body?: object) => Promise<{ status: number; data: Record<string, unknown> }>) => Promise<void>) {
  const server = http.createServer((req, res) => {
    void handlePocketImageGenRoute(req, res, {} as never, new URL(req.url || "/", "http://127.0.0.1"));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await run(async (query, body) => {
      const res = await fetch(`${base}/api/pocket/imagegen${query}`, {
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json", Origin: base },
        body: body && JSON.stringify(body),
      });
      return { status: res.status, data: (await res.json()) as Record<string, unknown> };
    });
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
}

/** The bot has made picture `i`. */
function finish(i: number) {
  const file = path.join(home, `made-${i}.png`);
  fs.writeFileSync(file, `picture ${i}`);
  expect(isInsideHermesHome(file)).toBe(true);
  runs[i].done(null, `MEDIA:${file.replace(/^[A-Z]:/i, "").replaceAll("\\", "/")}\n`);
}

let home = "";
beforeEach(() => {
  runs.length = 0;
  Object.assign(push, { sent: [], active: true, privateBots: [] });
  // On the project's own drive: the bot answers with a path like /a/b.png, which Windows reads relative to it.
  const base = path.join(process.cwd(), "node_modules", ".cache");
  fs.mkdirSync(base, { recursive: true });
  home = fs.mkdtempSync(path.join(base, "hp-img-"));
  vi.stubEnv("HERMES_HOME", home);
  vi.stubEnv("PUSH_DATA_DIR", path.join(home, "app"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

it("hands over every picture as soon as it is done, in a fixed order", async () => {
  const job = startImageJob("avatar", "anime", "", 3)!;
  await vi.waitFor(() => expect(runs).toHaveLength(3));
  expect(job).toMatchObject({ status: "running", images: [] });
  finish(2);
  await vi.waitFor(() => expect(job.images).toEqual([`${job.id}-2`]));
  expect(job.status).toBe("running");
  expect(fs.readFileSync(findImageFile(`${job.id}-2`)!, "utf8")).toBe("picture 2");
  finish(0);
  await vi.waitFor(() => expect(job.images).toEqual([`${job.id}-0`, `${job.id}-2`]));
  runs[1].done(null, "Das geht leider nicht.");
  await vi.waitFor(() => expect(job.status).toBe("done"));
  expect(job.images).toEqual([`${job.id}-0`, `${job.id}-2`]);
  expect(job.error).toBeUndefined();
});

it("asks for a different person in every picture", async () => {
  startImageJob("avatar", "women-bikini", "", 3);
  await vi.waitFor(() => expect(runs).toHaveLength(3));
  const looks = runs.map((run) => run.args.join(" ").match(/exactly this look[^:]*: ([^.]+)\./)?.[1]);
  expect(looks.every(Boolean)).toBe(true);
  expect(new Set(looks).size).toBe(3);
  for (const run of runs) run.done(null, "Das geht leider nicht.");
});

it("reports the refusal when no picture was made at all", async () => {
  const job = startImageJob("avatar", "anime", "", 3)!;
  await vi.waitFor(() => expect(runs).toHaveLength(3));
  for (const run of runs) run.done(null, "Das geht leider nicht.");
  await vi.waitFor(() => expect(job.status).toBe("error"));
  expect(job).toMatchObject({ images: [], error: "Das geht leider nicht." });
});

it("starts nothing twice when a request is repeated after a cut connection", async () => {
  const order = (id: string) => ({ id, kind: "avatar", style: "anime", subject: "", count: 1 });
  const [a, b, c] = ["a", "b", "c"].map((x) => x.repeat(16));
  await withRoute(async (call) => {
    expect(await call("", order(a))).toMatchObject({ status: 200, data: { jobId: a } });
    expect(await call("", order(b))).toMatchObject({ status: 200, data: { jobId: b } });
    // Two are running, so a third has to wait; asking for a known one again is no new job.
    expect(await call("", order(c))).toMatchObject({ status: 429 });
    expect(await call("", order(a))).toMatchObject({ status: 200, data: { jobId: a } });
    await vi.waitFor(() => expect(runs).toHaveLength(2));
    expect(await call(`?job=${a}`)).toMatchObject({ status: 200, data: { status: "running", images: [] } });
    for (const run of runs) run.done(null, "Das geht leider nicht.");
    await vi.waitFor(async () => expect((await call(`?job=${b}`)).data.status).toBe("error"));
    // An id that does not look like one is not used.
    const odd = await call("", order("../../x"));
    expect(odd.data.jobId).toMatch(/^[0-9a-f]{16}$/);
    await vi.waitFor(() => expect(runs).toHaveLength(3));
    runs[2].done(null, "Das geht leider nicht.");
  });
});

it("still hands out the finished pictures after the server was started anew", async () => {
  const id = "0123456789abcdef";
  fs.mkdirSync(getImageDir(), { recursive: true });
  for (const i of [0, 2]) fs.writeFileSync(path.join(getImageDir(), `${id}-${i}.png`), "x");
  await withRoute(async (call) => {
    expect(await call(`?job=${id}`)).toMatchObject({ status: 200, data: { status: "done", images: [`${id}-0`, `${id}-2`] } });
    expect((await call(`?job=${"f".repeat(16)}`)).status).toBe(404);
    expect((await call("?job=../../etc/passwd")).status).toBe(404);
  });
});

describe("the notification about finished pictures", () => {
  /** A new one for every test, because the server remembers its jobs. */
  let id = "0".repeat(16);
  const order = (more: object = {}) => ({
    id, kind: "avatar", style: "anime", subject: "rote Haare", count: 2, owner: "avatar:mika", name: "Mika", ...more,
  });
  /** Calls the route without a network, so that the clock can be turned. */
  const call = async (query: string, body?: object, { method = body ? "POST" : "GET", origin = "http://app" } = {}) => {
    let data: Record<string, unknown> = {};
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, headers: { host: "app", origin } });
    const res = { writeHead: () => {}, end: (text: string) => void (data = JSON.parse(text)) };
    await handlePocketImageGenRoute(req as never, res as never, {} as never, new URL(`http://app/api/pocket/imagegen${query}`));
    return data;
  };
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  /** The picture window is open and visible: it asks every 2.5 s. */
  const watch = async (ms: number) => {
    let last: Record<string, unknown> = {};
    for (let t = 0; t < ms; t += 2_500) {
      await pass(2_500);
      last = await call(`?job=${id}`);
    }
    return last;
  };
  beforeEach(() => {
    id = (parseInt(id, 16) + 1).toString(16).padStart(16, "0");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  });
  afterEach(() => void vi.useRealTimers());

  it("comes at once when the phone has been locked for a while, and leads back to the pictures", async () => {
    await call("", order());
    expect(await watch(10_000)).toMatchObject({ status: "running", notify: true });
    await pass(20_000);
    finish(0);
    await pass(0);
    expect(push.sent).toEqual([]);
    finish(1);
    await pass(0);
    expect(push.sent).toEqual([{
      title: "Bilder für Mika",
      body: "2 Vorschläge sind fertig. Tippe, um einen auszusuchen.",
      tag: "hermes-images-avatar:mika",
      url: `/?image=avatar%3Amika&job=${id}&style=anime`,
    }]);
    // What was typed is nobody's business on a lock screen.
    expect(JSON.stringify(push.sent)).not.toContain("rote Haare");
    await pass(60_000);
    expect(push.sent).toHaveLength(1);
  });

  it("does not come while someone is looking at the picture window", async () => {
    await call("", order());
    await watch(20_000);
    finish(0);
    finish(1);
    const end = await watch(2_500);
    expect(end).toMatchObject({ status: "done", images: [`${id}-0`, `${id}-1`] });
    expect(end.notify).toBeUndefined();
    await pass(60_000);
    expect(push.sent).toEqual([]);
  });

  it("comes a little later when the phone was locked just before the end", async () => {
    await call("", order());
    await watch(20_000);
    await pass(1_000);
    finish(0);
    runs[1].done(null, "Das geht leider nicht.");
    await pass(6_000);
    expect(push.sent).toEqual([]);
    await pass(1_500);
    expect(push.sent).toMatchObject([{ body: "Ein Vorschlag ist fertig. Tippe, um ihn anzusehen." }]);
  });

  it("does not come when a picture was taken before all of them were done", async () => {
    await call("", order());
    await watch(10_000);
    finish(0);
    await watch(2_500);
    // Only the app itself may say so.
    const foreign = { method: "DELETE", origin: "http://elsewhere" };
    expect(await call(`?job=${id}`, undefined, foreign)).toMatchObject({ error: "forbidden_origin" });
    expect((await call(`?job=${id}`)).notify).toBe(true);
    await call(`?job=${id}`, undefined, { method: "DELETE" });
    finish(1);
    await pass(60_000);
    expect(push.sent).toEqual([]);
    expect(await call(`?job=${id}`)).toMatchObject({ status: "done", images: [`${id}-0`, `${id}-1`] });
  });

  it("also says when nothing came of it, without repeating the bot's words", async () => {
    await call("", order({ kind: "background", owner: "background", name: "den Chat-Hintergrund" }));
    await pass(20_000);
    for (const run of runs) run.done(null, "Dafür fehlt mir die Freigabe.");
    await pass(0);
    expect(push.sent).toMatchObject([{
      title: "Bilder für den Chat-Hintergrund",
      body: "Das hat leider nicht geklappt. Tippe, um es noch einmal zu versuchen.",
      url: `/?image=background&job=${id}&style=anime`,
    }]);
    expect(await call(`?job=${id}`)).toMatchObject({ status: "error", error: "Dafür fehlt mir die Freigabe." });
  });

  it.each([
    ["the app does not say whose pictures they are, as for private bots", { owner: undefined }, {}],
    ["the bot is private on the server", {}, { privateBots: ["mika"] }],
    ["notifications are switched off", {}, { active: false }],
    ["the owner makes no sense", { owner: "avatar:../mika" }, {}],
  ])("never comes when %s", async (_, more, setup) => {
    Object.assign(push, setup);
    await call("", order(more));
    expect((await call(`?job=${id}`)).notify).toBeUndefined();
    finish(0);
    finish(1);
    await pass(60_000);
    expect(push.sent).toEqual([]);
  });
});
