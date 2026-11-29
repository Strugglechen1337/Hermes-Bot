import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import type { ServerConfig } from "./config.js";
import { parseBrowserCdpPort } from "./browserDesktop.js";
import { type OwnBrowser, ownBrowserFor } from "./ownBrowsers.js";
import { isBotPrivateOnServer, verifyHermesSession } from "./push.js";
import { isSameOriginRequest } from "./security.js";

/**
 * Which shared browser a bot uses: the shopping browser (port 9223, keeps shop logins), the research
 * browser (9224, read-only) or none. Stored where Hermes reads it: `browser.cdp_url` in the bot's config.yaml.
 * Changes write a timestamped backup first. Private bots never get a browser.
 */
export type BrowserKind = "none" | "research" | "shopping" | "own";
export const KIND_PORT: Record<"shopping" | "research", number> = { shopping: 9223, research: 9224 };
const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

export function kindFromPort(port: number | null, profile?: string): BrowserKind {
  if (profile && port !== null && ownBrowserFor(profile)?.cdpPort === port) return "own";
  if (port === KIND_PORT.shopping) return "shopping";
  if (port === KIND_PORT.research) return "research";
  return "none";
}

/** Sets (or, with `url` null, removes) `browser.cdp_url` and leaves everything else as it was. */
export function setCdpUrl(configText: string, url: string | null): string {
  const lines = configText.split("\n");
  const out: string[] = [];
  let inBrowser = false;
  let seen = false;
  let done = false;
  let indent = "  ";
  const flush = () => {
    if (inBrowser && !done && url !== null) {
      out.push(`${indent}cdp_url: ${url}`);
      done = true;
    }
  };
  for (const line of lines) {
    if (/^browser:[ \t]*\r?$/.test(line)) {
      out.push(line);
      inBrowser = true;
      seen = true;
      continue;
    }
    if (inBrowser && /^[^ \t#\r]/.test(line)) {
      flush();
      inBrowser = false;
    }
    if (inBrowser && /^[ \t]+[A-Za-z_]/.test(line)) {
      indent = (line.match(/^[ \t]+/) as RegExpMatchArray)[0];
      if (/^[ \t]+cdp_url[ \t]*:/.test(line)) {
        if (url !== null) out.push(`${indent}cdp_url: ${url}`);
        done = true;
        continue;
      }
    }
    out.push(line);
  }
  if (inBrowser) {
    // block runs to the end of the file; keep a trailing empty line last
    const trailing = out.length > 0 && out[out.length - 1] === "" ? out.pop() : undefined;
    flush();
    if (trailing !== undefined) out.push(trailing);
  }
  let result = out.join("\n");
  if (!seen && url !== null) {
    result = result.replace(/\n*$/, "\n") + `\nbrowser:\n  cdp_url: ${url}\n`;
  }
  return result;
}

function hermesHomeDir(override?: string): string {
  return override || process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
}

export function configPathFor(profile: string, hermesHome?: string): string | null {
  if (profile !== "default" && !SAFE_PROFILE_NAME_RE.test(profile)) return null;
  const home = hermesHomeDir(hermesHome);
  return profile === "default" ? path.join(home, "config.yaml") : path.join(home, "profiles", profile, "config.yaml");
}

export function readBrowserKind(profile: string, hermesHome?: string): BrowserKind {
  const file = configPathFor(profile, hermesHome);
  if (!file) return "none";
  try {
    return kindFromPort(parseBrowserCdpPort(fs.readFileSync(file, "utf8")), profile);
  } catch {
    return "none";
  }
}

export type AssignResult = { ok: true; changed: boolean; kind: BrowserKind } | { ok: false; error: string };

/** Points a bot at a browser kind. A private bot may only have no browser or its very own one. */
export function applyBrowserKind(
  profile: string,
  kind: BrowserKind,
  opts: { hermesHome?: string; isPrivate?: (name: string) => boolean; now?: number } = {}
): AssignResult {
  const file = configPathFor(profile, opts.hermesHome);
  if (!file) return { ok: false, error: "invalid_profile" };
  if (kind !== "none" && kind !== "own" && (opts.isPrivate ?? isBotPrivateOnServer)(profile)) return { ok: false, error: "private_bot" };
  const own = kind === "own" ? ownBrowserFor(profile) : null;
  if (kind === "own" && !own) return { ok: false, error: "no_own_browser" };
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return { ok: false, error: "not_found" };
  }
  const port = kind === "none" ? null : kind === "own" ? (own as OwnBrowser).cdpPort : KIND_PORT[kind];
  const next = setCdpUrl(text, port === null ? null : `http://127.0.0.1:${port}`);
  if (next === text) return { ok: true, changed: false, kind };
  const stamp = new Date(opts.now ?? Date.now()).toISOString().replace(/[-:T]/g, "").slice(0, 14);
  fs.copyFileSync(file, `${file}.bak-${stamp}`);
  fs.writeFileSync(file, next);
  return { ok: true, changed: true, kind };
}

/** Gives every non-private bot without a browser the research browser (installer option, off by default). */
export function syncAutoBrowser(opts: { hermesHome?: string; isPrivate?: (name: string) => boolean } = {}): string[] {
  const home = hermesHomeDir(opts.hermesHome);
  const names = ["default"];
  try {
    for (const entry of fs.readdirSync(path.join(home, "profiles"), { withFileTypes: true })) {
      if (entry.isDirectory() && SAFE_PROFILE_NAME_RE.test(entry.name)) names.push(entry.name);
    }
  } catch {
    // no profiles yet
  }
  const changed: string[] = [];
  for (const name of names) {
    const file = configPathFor(name, home);
    if (!file || !fs.existsSync(file)) continue;
    if (readBrowserKind(name, home) !== "none") continue;
    // A bot that already has any cdp_url (even another port) was set up on purpose.
    try {
      if (parseBrowserCdpPort(fs.readFileSync(file, "utf8")) !== null) continue;
    } catch {
      continue;
    }
    const res = applyBrowserKind(name, "research", { hermesHome: home, isPrivate: opts.isPrivate });
    if (res.ok && res.changed) changed.push(name);
  }
  return changed;
}

export function startBrowserAutoSync(): { stop: () => void } {
  if ((process.env.HERMES_POCKET_AUTO_BROWSER || "").trim() !== "research") return { stop: () => undefined };
  const run = () => {
    try {
      const changed = syncAutoBrowser();
      if (changed.length) console.log(`[hermes-pocket] research browser assigned to: ${changed.join(", ")}`);
    } catch {
      // best effort
    }
  };
  const first = setTimeout(run, 25_000);
  const timer = setInterval(run, 10 * 60_000);
  first.unref();
  timer.unref();
  return {
    stop: () => {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}

async function cdpUp(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1200) });
    return res.ok;
  } catch {
    return false;
  }
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 8 * 1024) return {};
    chunks.push(buf);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** GET ?profile= -> { kind, installed }, POST { profile, kind } -> assigns the browser. */
export async function handlePocketBrowserAssignRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL
): Promise<boolean> {
  if (!(await verifyHermesSession(req, config))) {
    sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }
  const method = (req.method || "GET").toUpperCase();
  if (method === "GET") {
    const profile = (parsedUrl.searchParams.get("profile") || "").trim();
    const [shop, research] = await Promise.all([cdpUp(KIND_PORT.shopping), cdpUp(KIND_PORT.research)]);
    const own = ownBrowserFor(profile);
    sendJson(res, 200, {
      ok: true,
      kind: readBrowserKind(profile),
      installed: shop || research,
      own: own ? { available: await cdpUp(own.cdpPort), label: own.label } : null,
      private: profile !== "default" && isBotPrivateOnServer(profile),
    });
    return true;
  }
  if (method !== "POST") {
    sendJson(res, 405, { error: "method_not_allowed" });
    return true;
  }
  if (!isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "forbidden_origin" });
    return true;
  }
  const body = await readJsonBody(req);
  const profile = typeof body.profile === "string" ? body.profile.trim() : "";
  const kind =
    body.kind === "shopping" || body.kind === "research" || body.kind === "own" || body.kind === "none" ? body.kind : null;
  if (!profile || !kind) {
    sendJson(res, 400, { error: "bad_request" });
    return true;
  }
  const result = applyBrowserKind(profile, kind);
  if (!result.ok) {
    sendJson(res, result.error === "private_bot" ? 403 : result.error === "no_own_browser" ? 409 : 404, { error: result.error });
    return true;
  }
  sendJson(res, 200, { ok: true, kind: result.kind, changed: result.changed });
  return true;
}
