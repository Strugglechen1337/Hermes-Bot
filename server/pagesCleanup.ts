import fs from "node:fs";
import path from "node:path";
import { PAGE_ID_PATTERN, getPagesDir } from "./pages.js";
import { loadServerUiPreferences } from "./preferences.js";

/**
 * Briefings & Seiten are not kept forever: with the monthly clean-up on (the default), everything from
 * before the first of the current month is deleted, so every month starts fresh. A page without a known
 * date is never deleted. The daily data backup still holds what was there the day before.
 */
export function startOfMonth(nowMs: number): number {
  const d = new Date(nowMs);
  return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0).getTime();
}

/** Deletes pages created before `cutoffMs`. Returns how many were removed. */
export function deletePagesBefore(cutoffMs: number, dir = getPagesDir()): number {
  let removed = 0;
  let files: string[] = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
  } catch {
    return 0;
  }
  for (const file of files) {
    const id = file.slice(0, -5);
    if (!PAGE_ID_PATTERN.test(id)) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as { createdAt?: unknown };
      if (typeof meta.createdAt !== "number" || meta.createdAt <= 0 || meta.createdAt >= cutoffMs) continue;
      fs.rmSync(path.join(dir, `${id}.html`), { force: true });
      fs.rmSync(path.join(dir, file), { force: true });
      removed += 1;
    } catch {
      // unreadable entry: leave it
    }
  }
  return removed;
}

export function runPagesCleanupOnce(opts: { nowMs?: number; enabled?: boolean; dir?: string } = {}): number {
  const enabled = opts.enabled ?? loadServerUiPreferences().pagesMonthlyCleanup;
  if (!enabled) return 0;
  return deletePagesBefore(startOfMonth(opts.nowMs ?? Date.now()), opts.dir);
}

export function startPagesCleanup(): { stop: () => void } {
  const run = () => {
    try {
      const n = runPagesCleanupOnce();
      if (n > 0) console.log(`[hermes-pocket] monthly clean-up: ${n} old briefing(s) deleted`);
    } catch {
      // best effort
    }
  };
  const first = setTimeout(run, 3 * 60_000);
  const timer = setInterval(run, 6 * 3_600_000);
  first.unref();
  timer.unref();
  return {
    stop: () => {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}
