import { it, expect } from "vitest";
import { trackTask, finishTask, restore } from "./taskBoard";
import { savePref } from "./localOptions";
it("advances only matching submissions and never grants approval", () => {
  savePref(
    "board",
    JSON.stringify([
      { id: "a", title: "report", bot: "alpha", history: [], stage: 0 },
    ]),
  );
  trackTask("a", "beta", "session", "send");
  expect(restore()[0].stage).toBe(0);
  trackTask("a", "alpha", "session", "send");
  finishTask("session", "other", false);
  finishTask("other", "send", false);
  expect(restore()[0].stage).toBe(1);
  finishTask("session", "send", false);
  expect(restore()[0].stage).toBe(2);
  expect(restore()[0].history).toHaveLength(2);
  localStorage.clear();
});
