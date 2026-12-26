// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("web-push", async (original) => {
  const real = await original<typeof import("web-push") & { default?: typeof import("web-push") }>();
  return { default: { ...(real.default ?? real), sendNotification: send } };
});

import * as webpushModule from "web-push";
import { dispatchPushNotification } from "./push.js";

const webpush = (webpushModule as unknown as { default: typeof import("web-push") }).default;

let dir: string;
const fail = (more: object) => Object.assign(new Error("x"), more);

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-push-retry-"));
  process.env.PUSH_DATA_DIR = dir;
  const keys = webpush.generateVAPIDKeys();
  fs.writeFileSync(
    path.join(dir, "push-store.json"),
    JSON.stringify({
      vapidPublicKey: keys.publicKey,
      vapidPrivateKey: keys.privateKey,
      botPushToken: "t".repeat(48),
      subscriptions: [{ endpoint: "https://push.example/1", keys: { p256dh: "a", auth: "b" } }],
    })
  );
  send.mockReset();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete process.env.PUSH_DATA_DIR;
  fs.rmSync(dir, { recursive: true, force: true });
});

it("sends a message again when the network was away for a moment", async () => {
  send.mockRejectedValueOnce(fail({ code: "EAI_AGAIN" })).mockRejectedValueOnce(fail({ code: "EAI_AGAIN" }));
  send.mockResolvedValue({ statusCode: 201, body: "", headers: {} });
  expect(await dispatchPushNotification({ title: "T", body: "B" })).toMatchObject({ sent: 0, failed: 1 });
  await vi.advanceTimersByTimeAsync(20_000);
  expect(send).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(send).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(600_000);
  expect(send).toHaveBeenCalledTimes(3);
});

it("does not repeat what the push service answered or may have received", async () => {
  send.mockRejectedValueOnce(fail({ statusCode: 500 })).mockRejectedValueOnce(fail({ code: "ECONNRESET" }));
  await dispatchPushNotification({ title: "T", body: "B" });
  await dispatchPushNotification({ title: "T", body: "B" });
  await vi.advanceTimersByTimeAsync(600_000);
  expect(send).toHaveBeenCalledTimes(2);
});
