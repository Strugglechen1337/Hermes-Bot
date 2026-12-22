import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Done = (err: Error | null, stdout: string) => void;
const runs = vi.hoisted(() => [] as { args: string[]; done: Done }[]);
vi.mock("node:child_process", async (original) => ({
  ...(await original<object>()),
  execFile: (_bin: string, args: string[], _options: object, done: Done) => void runs.push({ args, done }),
}));

import { findImageFile, isInsideHermesHome, startImageJob } from "./imageGen.js";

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
