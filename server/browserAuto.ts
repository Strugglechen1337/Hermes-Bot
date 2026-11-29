import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { applyBrowserKind, configPathFor, readBrowserKind, type AssignResult, type BrowserKind } from "./browserConfig.js";
import { parseBrowserCdpPort } from "./browserDesktop.js";
import { type OwnBrowser, ownBrowserFor, readOwnBrowsers } from "./ownBrowsers.js";
import { isBotPrivateOnServer } from "./push.js";

/**
 * Keeps every bot's browser right without any manual step:
 *  - a normal bot without a browser shares the research browser,
 *  - a private bot gets its very own browser (a Chromium container created on demand) and never a shared one.
 * Runs shortly after the start and then every minute, so a new bot, or a bot that was just made private,
 * is sorted out within about a minute. A bot that deliberately uses another browser (e.g. Einkauf) is left alone.
 */

const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

export interface AutoBrowserDeps {
  profiles: () => string[];
  isPrivate: (name: string) => boolean;
  kindOf: (name: string) => BrowserKind;
  hasCdpUrl: (name: string) => boolean;
  ownFor: (name: string) => OwnBrowser | null;
  ownCount: () => number;
  apply: (name: string, kind: BrowserKind) => AssignResult;
  provision: (name: string) => Promise<boolean>;
  maxOwn: number;
}

/** One pass. Returns a short log line per change. */
export async function runBrowserAutoSync(deps: AutoBrowserDeps): Promise<string[]> {
  const log: string[] = [];
  for (const name of deps.profiles()) {
    const isDefault = name === "default";
    const priv = !isDefault && deps.isPrivate(name);
    const kind = deps.kindOf(name);
    if (priv) {
      if (kind === "own") continue;
      let own = deps.ownFor(name);
      if (!own) {
        if (deps.ownCount() >= deps.maxOwn) {
          log.push(`${name}: no own browser (limit of ${deps.maxOwn} reached)`);
          continue;
        }
        if (!(await deps.provision(name))) {
          log.push(`${name}: own browser could not be created`);
          continue;
        }
        own = deps.ownFor(name);
        if (!own) continue;
      }
      const res = deps.apply(name, "own");
      if (res.ok && res.changed) log.push(`${name}: own browser assigned`);
      continue;
    }
    if (kind === "none" && !deps.hasCdpUrl(name)) {
      const res = deps.apply(name, "research");
      if (res.ok && res.changed) log.push(`${name}: research browser assigned`);
    }
  }
  return log;
}

export function browserDir(): string {
  const envFile = process.env.HERMES_POCKET_BROWSER_ENV?.trim();
  return envFile ? path.dirname(envFile) : path.join(os.homedir(), "hermes-browser");
}

/** The shared browsers are installed when their compose file is there. */
export function browsersInstalled(dir = browserDir()): boolean {
  return fs.existsSync(path.join(dir, "compose.yaml"));
}

function provisionScript(): string {
  return process.env.HERMES_POCKET_OWN_BROWSER_SCRIPT?.trim() || path.join(process.cwd(), "scripts", "browser-add-own.sh");
}

function provisionOwnBrowser(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    const script = provisionScript();
    if (!SAFE_PROFILE_NAME_RE.test(name) || !fs.existsSync(script)) return resolve(false);
    execFile("bash", [script, name, `Browser von ${name}`], { timeout: 300_000, cwd: browserDir() }, (err) => {
      readOwnBrowsers(undefined, 0); // refresh the registry cache
      resolve(!err && ownBrowserFor(name) !== null);
    });
  });
}

function hermesHome(): string {
  return process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
}

function listProfiles(): string[] {
  const names = ["default"];
  try {
    for (const e of fs.readdirSync(path.join(hermesHome(), "profiles"), { withFileTypes: true })) {
      if (e.isDirectory() && SAFE_PROFILE_NAME_RE.test(e.name)) names.push(e.name);
    }
  } catch {
    // no profiles yet
  }
  return names;
}

export function defaultDeps(): AutoBrowserDeps {
  return {
    profiles: listProfiles,
    isPrivate: isBotPrivateOnServer,
    kindOf: (n) => readBrowserKind(n),
    hasCdpUrl: (n) => {
      const file = configPathFor(n);
      try {
        return file !== null && parseBrowserCdpPort(fs.readFileSync(file, "utf8")) !== null;
      } catch {
        return true; // unreadable: do not touch
      }
    },
    ownFor: (n) => ownBrowserFor(n),
    ownCount: () => Object.keys(readOwnBrowsers(undefined, 0)).length,
    apply: (n, k) => applyBrowserKind(n, k),
    provision: provisionOwnBrowser,
    maxOwn: Math.max(0, Number(process.env.HERMES_POCKET_MAX_OWN_BROWSERS) || 6),
  };
}

export function startBrowserAutoSync(): { stop: () => void } {
  const mode = (process.env.HERMES_POCKET_AUTO_BROWSER || "").trim().toLowerCase();
  if (mode === "off") return { stop: () => undefined };
  let running = false;
  const failedAt = new Map<string, number>();
  const run = async () => {
    if (running || !browsersInstalled()) return;
    running = true;
    try {
      const base = defaultDeps();
      const log = await runBrowserAutoSync({
        ...base,
        // do not retry a failed provisioning more often than every 15 minutes
        provision: async (name) => {
          const last = failedAt.get(name);
          if (last && Date.now() - last < 15 * 60_000) return false;
          const ok = await base.provision(name);
          if (ok) failedAt.delete(name);
          else failedAt.set(name, Date.now());
          return ok;
        },
      });
      if (log.length) console.log(`[hermes-pocket] browsers: ${log.join("; ")}`);
    } catch {
      // best effort
    } finally {
      running = false;
    }
  };
  const first = setTimeout(() => void run(), 30_000);
  const timer = setInterval(() => void run(), 60_000);
  first.unref();
  timer.unref();
  return {
    stop: () => {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}
