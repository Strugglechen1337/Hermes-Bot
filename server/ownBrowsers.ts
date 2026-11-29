import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Own browsers: a bot (typically a private one such as the shopping/vault bot) can have its own Chromium
 * container instead of sharing the research/shopping browser. `scripts/browser-add-own.sh` creates the
 * container and records it in `own-browsers.json` next to the compose files; the app only reads that
 * registry, it never starts containers itself.
 *
 *   { "emma": { "cdpPort": 9225, "deskPort": 3020, "label": "Emmas Browser" } }
 */

export interface OwnBrowser {
  cdpPort: number;
  deskPort: number;
  label: string;
}

const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
export const OWN_CDP_MIN = 9225;
export const OWN_CDP_MAX = 9299;
const OWN_DESK_MIN = 3020;
const OWN_DESK_MAX = 3099;

export function ownBrowsersFile(): string {
  const configured = process.env.HERMES_POCKET_OWN_BROWSERS?.trim();
  if (configured) return configured;
  const envFile = process.env.HERMES_POCKET_BROWSER_ENV?.trim();
  const dir = envFile ? path.dirname(envFile) : path.join(os.homedir(), "hermes-browser");
  return path.join(dir, "own-browsers.json");
}

export function parseOwnBrowsers(raw: unknown): Record<string, OwnBrowser> {
  const out: Record<string, OwnBrowser> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const usedCdp = new Set<number>();
  for (const [profile, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!SAFE_PROFILE_NAME_RE.test(profile) || !value || typeof value !== "object") continue;
    const v = value as Record<string, unknown>;
    const cdpPort = Number(v.cdpPort);
    const deskPort = Number(v.deskPort);
    if (!Number.isInteger(cdpPort) || cdpPort < OWN_CDP_MIN || cdpPort > OWN_CDP_MAX || usedCdp.has(cdpPort)) continue;
    if (!Number.isInteger(deskPort) || deskPort < OWN_DESK_MIN || deskPort > OWN_DESK_MAX) continue;
    usedCdp.add(cdpPort);
    out[profile] = {
      cdpPort,
      deskPort,
      label: typeof v.label === "string" && v.label.trim() ? v.label.trim().slice(0, 60) : "Eigener Browser",
    };
  }
  return out;
}

let cache: { at: number; file: string; value: Record<string, OwnBrowser> } | null = null;

export function readOwnBrowsers(file = ownBrowsersFile(), maxAgeMs = 5000): Record<string, OwnBrowser> {
  const now = Date.now();
  if (cache && cache.file === file && now - cache.at < maxAgeMs) return cache.value;
  let value: Record<string, OwnBrowser> = {};
  try {
    value = parseOwnBrowsers(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    value = {};
  }
  cache = { at: now, file, value };
  return value;
}

export function ownBrowserFor(profile: string, file?: string): OwnBrowser | null {
  return readOwnBrowsers(file)[profile] ?? null;
}

/** Profile that owns the browser behind this CDP port, if any. */
export function ownerOfCdpPort(port: number | null, file?: string): string | null {
  if (port === null) return null;
  for (const [profile, b] of Object.entries(readOwnBrowsers(file))) if (b.cdpPort === port) return profile;
  return null;
}
