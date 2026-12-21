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
