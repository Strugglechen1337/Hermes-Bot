import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Done = (err: Error | null, stdout: string) => void;
const runs = vi.hoisted(() => [] as { args: string[]; done: Done }[]);
vi.mock("node:child_process", async (original) => ({
  ...(await original<object>()),
  execFile: (_bin: string, args: string[], _options: object, done: Done) => void runs.push({ args, done }),
}));

vi.mock("./push.js", async (original) => ({ ...(await original<object>()), verifyHermesSession: async () => true }));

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

let home = "";
beforeEach(() => {
  runs.length = 0;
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
  const finish = (i: number) => {
    const file = path.join(home, `made-${i}.png`);
    fs.writeFileSync(file, `picture ${i}`);
    expect(isInsideHermesHome(file)).toBe(true);
    runs[i].done(null, `MEDIA:${file.replace(/^[A-Z]:/i, "").replaceAll("\\", "/")}\n`);
  };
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
