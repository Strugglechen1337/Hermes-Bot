import fs from "node:fs";
import path from "node:path";
import { WebSocket } from "ws";
import { dispatchPushNotification, getPushBlockReason, getPushDataDir } from "./push.js";

/**
 * Login watcher: checks every few hours whether a shop login in a bot's persistent browser is
 * still there and warns (push) before it expires, so the shopping bot never fails mid-purchase.
 * Only cookie names/expiry are looked at – values are never read into logs or messages.
 * Configure with HERMES_POCKET_LOGIN_WATCH (JSON array); empty = disabled.
 */

export interface LoginWatchSpec {
  /** CDP port of the browser that holds the login. */
  cdp: number;
  /** Cookie domain suffix, e.g. `amazon.de`. */
  host: string;
  /** Cookie names that prove a logged-in session (any one is enough). */
  cookies: string[];
  /** Shown to the user, e.g. `Amazon`. */
  label: string;
  /** Bot profile that gets the push (deep link into its chat). */
  bot?: string;
}

export interface CookieInfo {
  name: string;
  domain: string;
  /** Unix seconds; -1 or 0 for session cookies. */
  expires: number;
}

export type LoginState = "ok" | "expiring" | "missing";

const DAY = 86_400;

export function evaluateLogin(
  cookies: CookieInfo[],
  spec: LoginWatchSpec,
  nowSec: number
): { state: LoginState; days?: number } {
  const host = spec.host.replace(/^\./, "");
  const hits = cookies.filter((c) => {
    const d = c.domain.replace(/^\./, "");
    return spec.cookies.includes(c.name) && (d === host || d.endsWith(`.${host}`));
  });
  const live = hits.filter((c) => !(c.expires > 0 && c.expires <= nowSec));
  if (live.length === 0) return { state: "missing" };
  const persistent = live.filter((c) => c.expires > 0);
  if (persistent.length === 0) return { state: "ok" };
  const latest = Math.max(...persistent.map((c) => c.expires));
  const days = Math.floor((latest - nowSec) / DAY);
  return days < 3 ? { state: "expiring", days } : { state: "ok", days };
}

export function parseWatchSpecs(raw: string | undefined): LoginWatchSpec[] {
  if (!raw?.trim()) return [];
  try {
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(
        (x): x is LoginWatchSpec =>
          !!x &&
          typeof x === "object" &&
          Number.isInteger((x as LoginWatchSpec).cdp) &&
          typeof (x as LoginWatchSpec).host === "string" &&
          Array.isArray((x as LoginWatchSpec).cookies) &&
          typeof (x as LoginWatchSpec).label === "string"
      )
      .slice(0, 10);
  } catch {
    return [];
  }
}

/** Reads all cookies of the browser over its browser-level CDP socket. */
export async function readBrowserCookies(cdpPort: number): Promise<CookieInfo[]> {
  const res = await fetch(`http://127.0.0.1:${cdpPort}/json/version`, { signal: AbortSignal.timeout(4000) });
  const { webSocketDebuggerUrl } = (await res.json()) as { webSocketDebuggerUrl?: string };
  if (!webSocketDebuggerUrl) throw new Error("no_browser_ws");
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(webSocketDebuggerUrl);
    let settled = false;
    const finish = (err?: Error, value?: CookieInfo[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(value ?? []);
    };
    const timer = setTimeout(() => {
      ws.terminate();
      finish(new Error("cdp_timeout"));
    }, 8000);
    ws.on("open", () => ws.send(JSON.stringify({ id: 1, method: "Storage.getCookies" })));
    ws.on("message", (raw) => {
      let msg: { id?: number; result?: { cookies?: CookieInfo[] } };
      try {
        msg = JSON.parse(String(raw)) as { id?: number; result?: { cookies?: CookieInfo[] } };
      } catch {
        return;
      }
      if (msg.id !== 1) return;
      ws.close();
      finish(
        undefined,
        (msg.result?.cookies ?? []).map((c) => ({ name: c.name, domain: c.domain, expires: c.expires }))
      );
    });
    ws.on("error", (e) => {
      finish(e instanceof Error ? e : new Error(String(e)));
    });
    ws.on("close", () => {
      finish(new Error("cdp_closed"));
    });
  });
}

interface WatchState {
  [key: string]: { state: LoginState; notifiedAt: number };
}

function statePath(): string {
  return path.join(getPushDataDir(), "login-watch.json");
}

function loadState(): WatchState {
  try {
    return JSON.parse(fs.readFileSync(statePath(), "utf8")) as WatchState;
  } catch {
    return {};
  }
}

/** One check round; pushes at most once per day per login and only when it is not fine. */
export async function runLoginWatchOnce(
  specs: LoginWatchSpec[],
  deps: {
    read?: (port: number) => Promise<CookieInfo[]>;
    push?: typeof dispatchPushNotification;
    now?: () => number;
  } = {}
): Promise<void> {
  const read = deps.read ?? readBrowserCookies;
  const push = deps.push ?? dispatchPushNotification;
  const now = deps.now ?? Date.now;
  const state = loadState();
  for (const spec of specs) {
    const key = `${spec.cdp}:${spec.host}`;
    let result: { state: LoginState; days?: number };
    try {
      result = evaluateLogin(await read(spec.cdp), spec, Math.floor(now() / 1000));
    } catch {
      continue; // browser down – the container health check is the right place for that
    }
    const prev = state[key];
    const dueAgain = !prev || now() - prev.notifiedAt > DAY * 1000;
    if (result.state !== "ok" && (prev?.state !== result.state || dueAgain)) {
      const body =
        result.state === "missing"
          ? `${spec.label}: Die Anmeldung ist weg. Bitte im Browser neu anmelden, bevor eingekauft wird.`
          : `${spec.label}: Die Anmeldung läuft in ${result.days ?? 0} Tag(en) ab. Melde dich bei Gelegenheit neu an.`;
      if (!getPushBlockReason(spec.bot || "")) {
        await push({ title: "Anmeldung prüfen", body, bot: spec.bot, tag: `login-${spec.label}` }).catch(
          () => undefined
        );
      }
      state[key] = { state: result.state, notifiedAt: now() };
    } else if (result.state === "ok") {
      state[key] = { state: "ok", notifiedAt: prev?.notifiedAt ?? 0 };
    }
  }
  try {
    fs.mkdirSync(path.dirname(statePath()), { recursive: true });
    fs.writeFileSync(statePath(), JSON.stringify(state), { mode: 0o600 });
  } catch {
    // non-fatal
  }
}

export function startLoginWatcher(raw = process.env.HERMES_POCKET_LOGIN_WATCH): { stop: () => void } {
  const specs = parseWatchSpecs(raw);
  if (specs.length === 0) return { stop: () => undefined };
  const tick = () => void runLoginWatchOnce(specs);
  const first = setTimeout(tick, 60_000);
  const timer = setInterval(tick, 6 * 60 * 60 * 1000);
  first.unref?.();
  timer.unref?.();
  return {
    stop: () => {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}
