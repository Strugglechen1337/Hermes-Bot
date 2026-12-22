// @vitest-environment node
import { it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { boardTransaction } from "./taskBoard.js";
import type { Snapshot } from "../shared/board.js";
it("separates users and preserves private tasks across public changes", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-board-"));
  try {
    const open = () => false;
    const hide = (bot: string) => bot === "beta";
    const get = (id: string, privacy: (s: string) => boolean = open) =>
      boardTransaction(dir, id, privacy).body as Snapshot;
    const task = {
      id: "a",
      bot: "beta",
      title: "Report",
      stage: 0,
      history: [],
      result: "",
    };
    expect(
      boardTransaction(dir, "one", open, { ...get("one"), items: [task] })
        .status,
    ).toBe(200);
    expect(get("two").items).toEqual([]);
    const visible = get("one", hide);
    expect(visible.items).toEqual([]);
    expect(
      boardTransaction(dir, "one", hide, { ...visible, items: [task] }).status,
    ).toBe(403);
    expect(
      boardTransaction(dir, "one", hide, { ...visible, items: [task] }).body,
    ).toEqual({ error: "private_profile", ids: ["a"] });
    expect(
      boardTransaction(dir, "one", hide, {
        ...visible,
        items: [{ ...task, id: "b", bot: "alpha" }],
      }).status,
    ).toBe(200);
    expect(get("one").items).toHaveLength(2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
