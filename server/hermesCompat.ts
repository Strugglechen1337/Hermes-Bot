import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { dispatchPushNotification, getPushDataDir } from "./push.js";

const execFileAsync = promisify(execFile);

/**
 * Hermes updates itself on this server. The app depends on Hermes' routes and on the shape of its session
 * database, so after every Hermes update (and once a day) we check that those are still there and send ONE
 * notification when something is missing. Routes are probed without a login: a 401/403 means "exists",
 * a 404 or an error means "gone".
 */
export const PROBES: { path: string; accept: number[] }[] = [
  { path: "/api/status", accept: [200] },
  { path: "/api/auth/me", accept: [200, 401, 403] },
  { path: "/api/profiles", accept: [200, 401, 403] },
  { path: "/api/sessions?limit=1", accept: [200, 401, 403] },
  { path: "/api/cron/jobs", accept: [200, 401, 403] },
  { path: "/api/model/options", accept: [200, 401, 403] },
  { path: "/api/messaging/platforms", accept: [200, 401, 403] },
  { path: "/api/mcp/servers", accept: [200, 401, 403] },
  { path: "/api/providers/oauth", accept: [200, 401, 403] },
];

/** Columns the app reads straight from a bot's state.db. */
export const SCHEMA: Record<string, string[]> = {
  sessions: ["id", "source", "title", "started_at", "archived", "message_count", "input_tokens", "output_tokens"],
  messages: ["id", "session_id", "role", "content", "timestamp", "finish_reason", "tool_calls"],
};

export interface CompatResult {
  ok: boolean;
  version: string | null;
  failures: string[];
}

export interface CompatDeps {
  fetchFn?: (url: string) => Promise<{ status: number; json?: () => Promise<unknown> }>;
  columns?: (dbPath: string, table: string) => Promise<string[] | null>;
}

async function defaultColumns(dbPath: string, table: string): Promise<string[] | null> {
  try {
    const { stdout } = await execFileAsync("sqlite3", ["-readonly", "-cmd", ".timeout 2000", "-json", dbPath, `PRAGMA table_info(${table})`], {
      timeout: 4000,
      maxBuffer: 64 * 1024,
    });
    const rows = JSON.parse((stdout || "").trim() || "[]") as { name?: string }[];
    return rows.map((r) => String(r.name || ""));
  } catch {
    return null;
  }
}

async function defaultFetch(url: string): Promise<{ status: number; json?: () => Promise<unknown> }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  return { status: res.status, json: () => res.json() };
}

export async function runCompatCheck(
  baseUrl: string,
  opts: { hermesHome?: string } & CompatDeps = {}
): Promise<CompatResult> {
  const fetchFn = opts.fetchFn ?? defaultFetch;
  const columns = opts.columns ?? defaultColumns;
  const home = opts.hermesHome || process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
  const failures: string[] = [];
  let version: string | null = null;
  for (const probe of PROBES) {
    try {
      const res = await fetchFn(`${baseUrl.replace(/\/$/, "")}${probe.path}`);
      if (!probe.accept.includes(res.status)) failures.push(`Route ${probe.path.split("?")[0]} antwortet ${res.status}`);
      if (probe.path === "/api/status" && res.status === 200 && res.json) {
        const data = (await res.json()) as { version?: unknown };
        if (typeof data.version === "string") version = data.version;
      }
    } catch {
      failures.push(`Route ${probe.path.split("?")[0]} nicht erreichbar`);
    }
  }
  const dbPath = path.join(home, "state.db");
  if (fs.existsSync(dbPath)) {
    for (const [table, wanted] of Object.entries(SCHEMA)) {
      const have = await columns(dbPath, table);
      if (have === null) failures.push(`Tabelle ${table} nicht lesbar`);
      else {
        const missing = wanted.filter((c) => !have.includes(c));
        if (missing.length) failures.push(`Tabelle ${table}: Spalte ${missing.join(", ")} fehlt`);
      }
    }
  }
  const agentDir = path.join(home, "hermes-agent");
  if (fs.existsSync(agentDir) && !fs.existsSync(path.join(agentDir, "plugins", "image_gen", "openai-codex", "__init__.py"))) {
    failures.push("Bild-Erzeugung: Plugin openai-codex fehlt (Hermes-Update?)");
  }
  return { ok: failures.length === 0, version, failures };
}

interface CompatState extends CompatResult {
  at: number;
  notifiedKey?: string;
}

function statePath(): string {
  return path.join(getPushDataDir(), "hermes-compat.json");
}

export function readCompatState(): CompatState | null {
  try {
    return JSON.parse(fs.readFileSync(statePath(), "utf8")) as CompatState;
  } catch {
    return null;
  }
}

function writeCompatState(state: CompatState): void {
  fs.mkdirSync(getPushDataDir(), { recursive: true, mode: 0o700 });
  fs.writeFileSync(statePath(), JSON.stringify(state), { mode: 0o600 });
}

/** Runs the check, stores it and notifies once per distinct set of problems. */
export async function checkAndNotify(
  baseUrl: string,
  deps: CompatDeps & { push?: typeof dispatchPushNotification; now?: number; hermesHome?: string } = {}
): Promise<CompatResult> {
  const result = await runCompatCheck(baseUrl, deps);
  const previous = readCompatState();
  const key = result.failures.join("|");
  let notifiedKey = previous?.notifiedKey;
  if (!result.ok && key !== notifiedKey) {
    await (deps.push ?? dispatchPushNotification)({
      title: "Hermes Pocket",
      body: `Hermes${result.version ? ` (v${result.version})` : ""} weicht ab: ${result.failures.slice(0, 2).join("; ")}${
        result.failures.length > 2 ? " …" : ""
      }. Details: Konto → System & Gesundheit.`,
      tag: "hermes-compat",
      url: "/",
    }).catch(() => undefined);
    notifiedKey = key;
  }
  if (result.ok) notifiedKey = undefined;
  writeCompatState({ ...result, at: deps.now ?? Date.now(), ...(notifiedKey ? { notifiedKey } : {}) });
  return result;
}

export function startCompatWatcher(baseUrl: string): { stop: () => void } {
  if ((process.env.HERMES_POCKET_COMPAT_CHECK || "").trim().toLowerCase() === "off" || !baseUrl) {
    return { stop: () => undefined };
  }
  const tick = async () => {
    try {
      const state = readCompatState();
      const res = await defaultFetch(`${baseUrl.replace(/\/$/, "")}/api/status`).catch(() => null);
      let current: string | null = null;
      if (res && res.status === 200 && res.json) {
        const data = (await res.json()) as { version?: unknown };
        current = typeof data.version === "string" ? data.version : null;
      }
      const stale = !state || Date.now() - state.at > 24 * 3_600_000;
      const changed = current !== null && state?.version !== current;
      if (stale || changed) await checkAndNotify(baseUrl);
    } catch {
      // best effort
    }
  };
  const first = setTimeout(() => void tick(), 120_000);
  const timer = setInterval(() => void tick(), 30 * 60_000);
  first.unref();
  timer.unref();
  return {
    stop: () => {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}
