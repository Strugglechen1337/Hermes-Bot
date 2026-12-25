import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ONE_PASSWORD_TOKEN } from "./onePassword.js";

const SAFE_PROFILE_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

/** Every bot that may know a shared login: all but the asking one and private ones. */
export function shareTargets(
  asking: string,
  isPrivate: (name: string) => boolean,
  hermesHome = process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes")
): string[] {
  let names: string[] = [];
  try {
    names = fs
      .readdirSync(path.join(hermesHome, "profiles"), { withFileTypes: true })
      .filter((d) => d.isDirectory() && SAFE_PROFILE_RE.test(d.name))
      .map((d) => d.name);
  } catch {
    // no profiles folder: only the main bot
  }
  return [...new Set(["default", ...names])].filter((n) => n !== (asking || "default") && !isPrivate(n));
}

/**
 * Only a login the user made up a name for (NOVA_COCKPIT_PIN) is shared. Names Hermes itself reads
 * (model keys, channel tokens, mail accounts) would change how the other bots run, so they stay put.
 * The 1Password token is the exception: it opens the same vault for every bot.
 */
export function isOwnSecretName(envList: unknown, key: string): boolean {
  if (key === ONE_PASSWORD_TOKEN) return true;
  if (!envList || typeof envList !== "object") return false;
  const row = (envList as Record<string, unknown>)[key];
  return Boolean(row && typeof row === "object" && (row as { custom?: unknown }).custom === true);
}
