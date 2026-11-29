import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deletePagesBefore, runPagesCleanupOnce, startOfMonth } from "./pagesCleanup.js";

function makeDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-pages-"));
  const add = (id: string, createdAt: unknown) => {
    fs.writeFileSync(path.join(dir, `${id}.html`), "<p>x</p>");
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, title: id, createdAt }));
  };
  add("alt-oktober-abc123", new Date(2026, 9, 31, 22, 0).getTime());
  add("alt-ende-oktober-abc", new Date(2026, 9, 31, 23, 59).getTime());
  add("neu-november-abc123", new Date(2026, 10, 1, 0, 1).getTime());
  add("neu-heute-abc12345", new Date(2026, 10, 29, 5, 0).getTime());
  add("ohne-datum-abc1234", 0);
  return dir;
}
const NOW = new Date(2026, 10, 29, 13, 0).getTime();

describe("monthly briefing clean-up", () => {
  it("starts the month at the first, local midnight", () => {
    expect(startOfMonth(NOW)).toBe(new Date(2026, 10, 1, 0, 0).getTime());
  });
  it("deletes only pages from before this month (both files), keeps dateless ones", () => {
    const dir = makeDir();
    expect(deletePagesBefore(startOfMonth(NOW), dir)).toBe(2);
    expect(fs.readdirSync(dir).sort()).toEqual([
      "neu-heute-abc12345.html",
      "neu-heute-abc12345.json",
      "neu-november-abc123.html",
      "neu-november-abc123.json",
      "ohne-datum-abc1234.html",
      "ohne-datum-abc1234.json",
    ]);
  });
  it("does nothing when switched off, and is repeatable", () => {
    const dir = makeDir();
    expect(runPagesCleanupOnce({ nowMs: NOW, enabled: false, dir })).toBe(0);
    expect(fs.readdirSync(dir)).toHaveLength(10);
    expect(runPagesCleanupOnce({ nowMs: NOW, enabled: true, dir })).toBe(2);
    expect(runPagesCleanupOnce({ nowMs: NOW, enabled: true, dir })).toBe(0);
  });
});
