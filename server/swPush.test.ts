// @vitest-environment node
import { it, expect } from "vitest";
import fs from "node:fs";
import vm from "node:vm";
const code = fs.readFileSync("public/sw.js", "utf8");
function options(mode: string, tag: string, hour = 23) {
  const context = {
    tag,
    self: { addEventListener: () => {} },
    Date: class {
      getHours() {
        return hour;
      }
    },
    caches: {
      open: async () => ({ match: async () => ({ text: async () => mode }) }),
    },
  };
  return vm.runInNewContext(code + "\npushOptions(tag)", context);
}
it("keeps approvals and operational warnings audible during quiet hours", async () => {
  for (const tag of [
    "approval-1",
    "routine-watch-1",
    "login-test",
    "hermes-pocket-crash",
  ])
    expect(await options("silent", tag)).toEqual({ renotify: true });
});
it("limits silent delivery to the configured mode and overnight hours", async () => {
  expect(await options("night", "hermes-bot-alpha")).toEqual({
    silent: true,
    renotify: false,
  });
  expect(await options("night", "hermes-group-team", 7)).toEqual({
    renotify: true,
  });
  expect(await options("bundle", "hermes-group-team")).toEqual({
    renotify: false,
  });
  expect(await options("normal", "hermes-feed-refresh")).toEqual({
    renotify: true,
  });
});

it("always calls showNotification on push (iOS userVisibleOnly safety), posts live updates, handles subscription rotation, and clears group notifications", async () => {
  const listeners: Record<string, (ev: Record<string, unknown>) => void> = {};
  const shown: Array<{ title: string; opts: Record<string, unknown> }> = [];
  const posted: Array<Record<string, unknown>> = [];
  const fetched: Array<{ url: string; init?: Record<string, unknown> }> = [];
  let clientVisibility = "visible";
  const openNotifications = [
    { tag: "hermes-bot-alpha", data: { bot: "alpha" }, closed: false, close() { this.closed = true; } },
    { tag: "hermes-group-room-1", data: { room: "room-1" }, closed: false, close() { this.closed = true; } },
  ];

  const context = {
    URL,
    Promise,
    Uint8Array,
    atob,
    setTimeout,
    clearTimeout,
    fetch: async (url: string, init?: Record<string, unknown>) => {
      fetched.push({ url, init });
      return { ok: true, json: async () => ({}) };
    },
    caches: {
      open: async () => ({ match: async () => ({ text: async () => "normal" }) }),
    },
    self: {
      location: { origin: "https://bots.example.test" },
      navigator: { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" },
      skipWaiting: () => {},
      addEventListener: (type: string, fn: (ev: Record<string, unknown>) => void) => {
        listeners[type] = fn;
      },
      clients: {
        claim: async () => {},
        matchAll: async () => [
          {
            get visibilityState() {
              return clientVisibility;
            },
            postMessage: (msg: Record<string, unknown>) => posted.push(msg),
          },
        ],
      },
      registration: {
        showNotification: async (title: string, opts: Record<string, unknown>) => {
          shown.push({ title, opts });
        },
        getNotifications: async () => openNotifications,
        pushManager: {
          subscribe: async () => ({
            toJSON: () => ({
              endpoint: "https://web.push.apple.com/rotated",
              keys: { p256dh: "k1", auth: "k2" },
            }),
          }),
        },
      },
    },
  };
  vm.runInNewContext(code, context);

  const firePush = async (payload: Record<string, unknown>) => {
    let settled: Promise<unknown> = Promise.resolve();
    listeners.push({
      data: { json: () => payload, text: () => JSON.stringify(payload) },
      waitUntil: (p: Promise<unknown>) => {
        settled = p;
      },
    });
    await settled;
  };

  // 1. Even if a window client reports visibilityState === "visible" (common stale state on locked iOS PWAs),
  //    showNotification MUST still be called to satisfy WebKit's userVisibleOnly 3-strike rule.
  await firePush({
    title: "Alpha",
    body: "Antwort bereit",
    bot: "alpha",
    tag: "hermes-bot-alpha",
    url: "/?bot=alpha&session=s1",
  });
  expect(posted).toHaveLength(1);
  expect(posted[0]).toMatchObject({ type: "hp:bot-message", bot: "alpha", session: "s1" });
  expect(shown).toHaveLength(1);
  expect(shown[0]?.opts.tag).toBe("hermes-bot-alpha");

  // 2. Approval tag -> OS notification shown
  await firePush({
    title: "Alpha · Freigabe nötig",
    body: "Bitte bestätigen",
    bot: "alpha",
    tag: "approval-alpha",
    url: "/?bot=alpha",
  });
  expect(shown).toHaveLength(2);
  expect(shown[1]?.opts.tag).toBe("approval-alpha");

  // 3. Hidden/backgrounded client + ordinary group push -> OS notification shown
  clientVisibility = "hidden";
  await firePush({
    title: "Team",
    body: "Beta: Hallo",
    tag: "hermes-group-room-1",
    url: "/?tab=groups&room=room-1",
  });
  expect(shown).toHaveLength(3);
  expect(shown[2]?.opts.data).toMatchObject({ room: "room-1" });

  // 4. Clearing room notifications closes only the matching room notification
  let clearPromise: Promise<unknown> = Promise.resolve();
  listeners.message({
    data: { type: "hp:clear-bot-notifications", room: "room-1" },
    waitUntil: (p: Promise<unknown>) => {
      clearPromise = p;
    },
  });
  await clearPromise;
  expect(openNotifications[0]?.closed).toBe(false);
  expect(openNotifications[1]?.closed).toBe(true);

  // 5. pushsubscriptionchange re-subscribes and persists the new endpoint to the server
  let subChangePromise: Promise<unknown> = Promise.resolve();
  listeners.pushsubscriptionchange({
    oldSubscription: { options: { applicationServerKey: new Uint8Array([1, 2, 3]) } },
    waitUntil: (p: Promise<unknown>) => {
      subChangePromise = p;
    },
  });
  await subChangePromise;
  expect(fetched).toHaveLength(1);
  expect(fetched[0]?.url).toBe("/api/pocket/push/subscribe");
  expect(String(fetched[0]?.init?.body || "")).toContain("web.push.apple.com/rotated");
});
