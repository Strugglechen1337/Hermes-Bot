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

it("suppresses duplicate OS banners when an app window is visible, except for approvals and alerts, and clears group notifications", async () => {
  const listeners: Record<string, (ev: Record<string, unknown>) => void> = {};
  const shown: Array<{ title: string; opts: Record<string, unknown> }> = [];
  const posted: Array<Record<string, unknown>> = [];
  let clientVisibility = "visible";
  const openNotifications = [
    { tag: "hermes-bot-alpha", data: { bot: "alpha" }, closed: false, close() { this.closed = true; } },
    { tag: "hermes-group-room-1", data: { room: "room-1" }, closed: false, close() { this.closed = true; } },
  ];

  const context = {
    URL,
    Promise,
    setTimeout,
    clearTimeout,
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

  // 1. Visible client + ordinary bot reply -> live postMessage delivered, OS notification skipped
  await firePush({
    title: "Alpha",
    body: "Antwort bereit",
    bot: "alpha",
    tag: "hermes-bot-alpha",
    url: "/?bot=alpha&session=s1",
  });
  expect(posted).toHaveLength(1);
  expect(posted[0]).toMatchObject({ type: "hp:bot-message", bot: "alpha", session: "s1" });
  expect(shown).toHaveLength(0);

  // 2. Visible client + approval tag -> OS notification still shown
  await firePush({
    title: "Alpha · Freigabe nötig",
    body: "Bitte bestätigen",
    bot: "alpha",
    tag: "approval-alpha",
    url: "/?bot=alpha",
  });
  expect(shown).toHaveLength(1);
  expect(shown[0]?.opts.tag).toBe("approval-alpha");

  // 3. Hidden/backgrounded client + ordinary group push -> OS notification shown
  clientVisibility = "hidden";
  await firePush({
    title: "Team",
    body: "Beta: Hallo",
    tag: "hermes-group-room-1",
    url: "/?tab=groups&room=room-1",
  });
  expect(shown).toHaveLength(2);
  expect(shown[1]?.opts.data).toMatchObject({ room: "room-1" });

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
});
