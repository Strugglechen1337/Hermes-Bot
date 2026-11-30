import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ServerConfig } from "./config.js";
import { verifyHermesSession } from "./push.js";

/**
 * Which services a bot can already reach through its own settings file (`.env`): e-mail, Paperless,
 * Home Assistant, search keys … Only the NAMES of filled-in entries are looked at, never a value, and
 * the answer is a list of service names. Shown in the Connectors tab next to the hosted connectors.
 */

const SERVICES: [RegExp, string][] = [
  [/^GMAIL_/, "Gmail"],
  [/^EMAIL_(ADDRESS|PASSWORD|IMAP_HOST|SMTP_HOST)$/, "E-Mail-Postfach"],
  [/^PAPERLESS_/, "Paperless"],
  [/^(HASS|HOME_ASSISTANT)_/, "Home Assistant"],
  [/^BRAVE_SEARCH_/, "Brave-Suche"],
  [/^(TAVILY|SERPER|EXA|FIRECRAWL)_/, "Websuche"],
  [/^OBSIDIAN_/, "Obsidian"],
  [/^(NOTION)_/, "Notion"],
  [/^(GITHUB|GH)_TOKEN$/, "GitHub"],
  [/^TELEGRAM_BOT_TOKEN$/, "Telegram"],
  [/^(DISCORD)_BOT_TOKEN$/, "Discord"],
  [/^SPOTIFY_/, "Spotify"],
  [/^(GOOGLE_CALENDAR|GCAL|CALDAV)_/, "Kalender"],
  [/^OPENWEATHER/, "Wetter"],
];

const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

/** Service names for the filled-in entries of a `.env` text. */
export function servicesFromEnv(envText: string): string[] {
  const found = new Set<string>();
  for (const raw of envText.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    const value = m[2].trim().replace(/^["']|["']$/g, "");
    if (!value) continue;
    for (const [re, name] of SERVICES) {
      if (re.test(m[1])) {
        found.add(name);
        break;
      }
    }
  }
  return [...found].sort((a, b) => a.localeCompare(b, "de"));
}

export function readBotServices(profile: string, hermesHome = process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes")): string[] {
  if (!SAFE_PROFILE_NAME_RE.test(profile)) return [];
  const file = profile === "default" ? path.join(hermesHome, ".env") : path.join(hermesHome, "profiles", profile, ".env");
  try {
    return servicesFromEnv(fs.readFileSync(file, "utf8"));
  } catch {
    return [];
  }
}

export async function handlePocketBotAccessRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL,
  isPrivate: (name: string) => boolean
): Promise<boolean> {
  const send = (status: number, payload: Record<string, unknown>) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(payload));
  };
  if ((req.method || "GET").toUpperCase() !== "GET") {
    send(405, { error: "method_not_allowed" });
    return true;
  }
  if (!(await verifyHermesSession(req, config))) {
    send(401, { error: "unauthorized" });
    return true;
  }
  const profile = (parsedUrl.searchParams.get("profile") || "").trim();
  // a private bot's setup is not listed outside its vault
  send(200, { ok: true, services: profile && !isPrivate(profile) ? readBotServices(profile) : [] });
  return true;
}
