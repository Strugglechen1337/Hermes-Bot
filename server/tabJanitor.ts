import { readBotActivity } from "./botActivity.js";
import { readOwnBrowsers } from "./ownBrowsers.js";
import { isRecording } from "./browserRecorder.js";
import { discoverHermesProfileDbs } from "./pushWatcher.js";
import os from "node:os";
import path from "node:path";

/**
 * Closes forgotten tabs in the shared bot browsers. Bots are told to close their tabs, but they do not
 * always. A tab is closed when ALL of this holds: no bot has done anything for a while, the tab has been
 * open for a while, it is not among the newest few tabs, and nobody is recording a task in that browser.
 * Set HERMES_POCKET_TAB_CLEANUP=off to switch it off.
 */
export interface JanitorRule {
  name: string;
  port: number;
  /** No bot activity at all for this long before anything is closed. */
  idleMs: number;
  /** A tab must have been open at least this long. */
  minAgeMs: number;
  /** The newest N tabs are always kept. */
  keep: number;
}

export const DEFAULT_RULES: JanitorRule[] = [
  { name: "research", port: 9224, idleMs: 3 * 60_000, minAgeMs: 5 * 60_000, keep: 1 },
  { name: "shopping", port: 9223, idleMs: 20 * 60_000, minAgeMs: 30 * 60_000, keep: 2 },
];

export interface PageTarget {
  id: string;
  type?: string;
  url?: string;
}

/** Decides which tabs to close. `seenAt` is updated: new tabs get `now`, vanished tabs are forgotten. */
export function planTabClosures(
  targets: PageTarget[],
  seenAt: Map<string, number>,
  now: number,
  rule: Pick<JanitorRule, "minAgeMs" | "keep">,
  botsIdle: boolean
): string[] {
  const pages = targets.filter((t) => t.type === "page" && t.id);
  const current = new Set(pages.map((p) => p.id));
  for (const id of Array.from(seenAt.keys())) if (!current.has(id)) seenAt.delete(id);
  for (const p of pages) if (!seenAt.has(p.id)) seenAt.set(p.id, now);
  if (!botsIdle) return [];
  const newestFirst = [...pages].sort((a, b) => (seenAt.get(b.id) ?? 0) - (seenAt.get(a.id) ?? 0));
  return newestFirst
    .slice(Math.max(1, rule.keep))
    .filter((p) => now - (seenAt.get(p.id) ?? now) >= rule.minAgeMs)
    .map((p) => p.id);
}

interface JanitorDeps {
  now?: () => number;
  fetchTargets?: (port: number) => Promise<PageTarget[]>;
  closeTarget?: (port: number, id: string) => Promise<void>;
  lastActivityMs?: () => Promise<number | null>;
  recording?: (port: number) => boolean;
}

async function defaultFetchTargets(port: number): Promise<PageTarget[]> {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) });
  const list = res.ok ? ((await res.json()) as unknown) : null;
  if (!Array.isArray(list)) throw new Error("no_target_list");
  return list as PageTarget[];
}

async function defaultCloseTarget(port: number, id: string): Promise<void> {
  await fetch(`http://127.0.0.1:${port}/json/close/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(2000) });
}

async function defaultLastActivityMs(): Promise<number | null> {
  const home = process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
  const names = discoverHermesProfileDbs(home).map((t) => t.profileName);
  const all = await readBotActivity(names, { hermesHome: home });
  let latest: number | null = null;
  for (const a of Object.values(all)) if (a.lastMs !== null && (latest === null || a.lastMs > latest)) latest = a.lastMs;
  return latest;
}

/** One pass over all rules. Returns how many tabs were closed per browser. */
export async function runTabJanitorOnce(
  seen: Map<number, Map<string, number>>,
  rules: JanitorRule[] = DEFAULT_RULES,
  deps: JanitorDeps = {}
): Promise<Record<string, number>> {
  const now = (deps.now ?? Date.now)();
  const fetchTargets = deps.fetchTargets ?? defaultFetchTargets;
  const closeTarget = deps.closeTarget ?? defaultCloseTarget;
  const last = await (deps.lastActivityMs ?? defaultLastActivityMs)();
  const closed: Record<string, number> = {};
  for (const rule of rules) {
    let targets: PageTarget[];
    try {
      targets = await fetchTargets(rule.port);
    } catch {
      continue; // browser not installed or down
    }
    const map = seen.get(rule.port) ?? new Map<string, number>();
    seen.set(rule.port, map);
    const botsIdle = last === null ? true : now - last >= rule.idleMs;
    const free = !(deps.recording ?? isRecording)(rule.port);
    for (const id of planTabClosures(targets, map, now, rule, botsIdle && free)) {
      try {
        await closeTarget(rule.port, id);
        map.delete(id);
        closed[rule.name] = (closed[rule.name] ?? 0) + 1;
      } catch {
        // try again next pass
      }
    }
  }
  return closed;
}

export function startTabJanitor(): { stop: () => void } {
  if ((process.env.HERMES_POCKET_TAB_CLEANUP || "").trim().toLowerCase() === "off") return { stop: () => undefined };
  const seen = new Map<number, Map<string, number>>();
  const run = () => {
    const own: JanitorRule[] = Object.entries(readOwnBrowsers()).map(([profile, b]) => ({
      name: `own-${profile}`,
      port: b.cdpPort,
      idleMs: 20 * 60_000,
      minAgeMs: 30 * 60_000,
      keep: 2,
    }));
    void runTabJanitorOnce(seen, [...DEFAULT_RULES, ...own])
      .then((closed) => {
        const parts = Object.entries(closed).map(([n, c]) => `${c} in ${n}`);
        if (parts.length) console.log(`[hermes-pocket] closed idle browser tabs: ${parts.join(", ")}`);
      })
      .catch(() => undefined);
  };
  const first = setTimeout(run, 60_000);
  const timer = setInterval(run, 90_000);
  first.unref();
  timer.unref();
  return {
    stop: () => {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}
