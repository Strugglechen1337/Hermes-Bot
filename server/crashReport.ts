import fs from "node:fs";
import path from "node:path";
import { dispatchPushNotification, getPushDataDir } from "./push.js";

/**
 * When the service dies from an unhandled error, systemd restarts it. This remembers the error in a
 * small file (message only, no stack, no paths) and sends ONE push after the restart, so a silent
 * crash never goes unnoticed.
 */
const FILE = "last-crash.json";
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

function crashFile(dir = getPushDataDir()): string {
  return path.join(dir, FILE);
}

export function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return raw
    .replace(/(?:[A-Za-z]:)?[\\/][^\s:"']*[\\/][^\s:"']+/g, "<pfad>")
    .replace(/\s+/g, " ")
    .slice(0, 160);
}

export function recordCrash(err: unknown, dir = getPushDataDir(), now = Date.now()): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(crashFile(dir), JSON.stringify({ at: now, message: sanitizeErrorMessage(err) }), { mode: 0o600 });
  } catch {
    // nothing more we can do while crashing
  }
}

export async function reportPreviousCrash(
  deps: { dir?: string; now?: number; push?: typeof dispatchPushNotification } = {}
): Promise<boolean> {
  const dir = deps.dir ?? getPushDataDir();
  const file = crashFile(dir);
  let data: { at?: number; message?: string } | null = null;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8")) as { at?: number; message?: string };
  } catch {
    return false;
  }
  fs.rmSync(file, { force: true });
  const now = deps.now ?? Date.now();
  if (!data || typeof data.at !== "number" || now - data.at > MAX_AGE_MS) return false;
  await (deps.push ?? dispatchPushNotification)({
    title: "Hermes Pocket",
    body: `Der Dienst hatte einen Fehler und wurde automatisch neu gestartet. ${data.message || ""}`.trim(),
    tag: "hermes-pocket-crash",
    url: "/",
  }).catch(() => undefined);
  return true;
}

export function installCrashHandlers(): void {
  const die = (label: string) => (err: unknown) => {
    console.error(`[hermes-pocket] ${label}:`, err instanceof Error ? err.stack || err.message : err);
    recordCrash(err);
    process.exit(1);
  };
  process.on("uncaughtException", die("uncaught exception"));
  process.on("unhandledRejection", die("unhandled rejection"));
}
