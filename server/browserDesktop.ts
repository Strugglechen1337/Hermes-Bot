import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import type { ServerConfig } from "./config.js";
import { WebSocket } from "ws";
import { deskMap } from "./deskProxy.js";
import { isSameOriginRequest } from "./security.js";
import { verifyHermesSession } from "./push.js";
import { formatSteps, isRecording, startRecording, stopRecording } from "./browserRecorder.js";

/**
 * Tells the app which live browser desktop (KasmVNC behind Tailscale Serve) a bot is attached to,
 * so every bot chat can offer an "open browser" button. The bot's own `config.yaml` decides:
 * `browser.cdp_url: http://127.0.0.1:<port>`. The CDP port is mapped to the desktop port that is
 * published next to the app (same host, other HTTPS port). Private bots never get a desktop.
 */

const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

/** Port of `browser.cdp_url` in a Hermes profile `config.yaml`, or null. */
export function parseBrowserCdpPort(configText: string): number | null {
  const lines = configText.split(/\r?\n/);
  let inBrowser = false;
  let browserIndent = -1;
  let childIndent = -1;
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();
    if (!inBrowser) {
      if (indent === 0 && /^browser\s*:\s*$/.test(trimmed)) {
        inBrowser = true;
        browserIndent = indent;
      }
      continue;
    }
    if (indent <= browserIndent) {
      inBrowser = false;
      continue;
    }
    if (childIndent < 0) childIndent = indent;
    if (indent !== childIndent) continue; // belongs to a nested block
    const m = trimmed.match(/^cdp_url\s*:\s*["']?https?:\/\/[^:/\s"']+:(\d{2,5})/i);
    if (m) return Number(m[1]);
  }
  return null;
}

export function resolveBrowserDesktop(
  profileName: string,
  opts: { hermesHome?: string; isPrivate?: boolean } = {}
): { available: boolean; id?: string; path?: string; label?: string } {
  const clean = profileName.trim();
  if (!clean || !SAFE_PROFILE_NAME_RE.test(clean)) return { available: false };
  const hermesHome = opts.hermesHome || process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
  try {
    const file =
      clean === "default"
        ? path.join(hermesHome, "config.yaml")
        : path.join(hermesHome, "profiles", clean, "config.yaml");
    if (!fs.existsSync(file)) return { available: false };
    const cdpPort = parseBrowserCdpPort(fs.readFileSync(file, "utf8"));
    if (cdpPort === null) return { available: false };
    const entry = Object.hasOwn(deskMap(), String(cdpPort)) ? deskMap()[String(cdpPort)] : undefined;
    // A private bot never shows a shared browser, and owned browsers are only shown to their owner.
    if ((opts.isPrivate && entry?.owner !== clean) || (entry?.owner && entry.owner !== clean)) {
      return { available: false };
    }
    return entry
      ? { available: true, id: String(cdpPort), path: `/desk/${cdpPort}/`, label: entry.label }
      : { available: false };
  } catch {
    return { available: false };
  }
}

/** Host and title of the page a bot is looking at (no path, no query string). */
export function describeCurrentPage(
  list: { type?: string; url?: string; title?: string }[]
): { host: string; title: string } | null {
  for (const t of list) {
    if (t.type !== "page" || !t.url) continue;
    try {
      const u = new URL(t.url);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      return { host: u.hostname.replace(/^www\./, ""), title: (t.title || "").replace(/\s+/g, " ").trim().slice(0, 80) };
    } catch {
      // not a URL
    }
  }
  return null;
}

interface CdpTarget {
  type?: string;
  webSocketDebuggerUrl?: string;
}

/** Runs CDP commands on one page websocket and resolves with each result (5 s per command). */
function cdpSession(
  wsUrl: string,
  commands: { method: string; params?: Record<string, unknown> }[]
): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const results: unknown[] = [];
    let next = 0;
    let settled = false;
    const finish = (err?: Error, value?: unknown[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(value ?? []);
    };
    const timer = setTimeout(() => {
      ws.terminate();
      finish(new Error("cdp_timeout"));
    }, 5000 * Math.max(1, commands.length));
    const sendNext = () => ws.send(JSON.stringify({ id: next + 1, ...commands[next] }));
    ws.on("open", sendNext);
    ws.on("message", (raw) => {
      let msg: { id?: number; result?: unknown; error?: { message?: string } };
      try {
        msg = JSON.parse(String(raw)) as { id?: number; result?: unknown; error?: { message?: string } };
      } catch {
        return;
      }
      if (msg.id !== next + 1) return;
      if (msg.error) {
        ws.close();
        finish(new Error(msg.error.message || "cdp_error"));
        return;
      }
      results.push(msg.result);
      next += 1;
      if (next >= commands.length) {
        ws.close();
        finish(undefined, results);
      } else sendNext();
    });
    ws.on("error", (e) => {
      finish(e instanceof Error ? e : new Error(String(e)));
    });
    ws.on("close", () => {
      finish(new Error("cdp_closed"));
    });
  });
}

const MAX_INSERT_CHARS = 5000;

/** Websocket URL of the page tab the user currently sees (falls back to the first tab). */
async function visiblePageWs(cdpPort: number): Promise<string> {
  const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`, { signal: AbortSignal.timeout(4000) });
  const pages = ((await res.json()) as CdpTarget[]).filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
  if (pages.length === 0) throw new Error("no_page");
  let chosen = pages[0];
  for (const p of pages) {
    try {
      const [r] = (await cdpSession(p.webSocketDebuggerUrl as string, [
        { method: "Runtime.evaluate", params: { expression: "document.visibilityState", returnByValue: true } },
      ])) as { result?: { value?: string } }[];
      if (r?.result?.value === "visible") {
        chosen = p;
        break;
      }
    } catch {
      // try next page
    }
  }
  return chosen.webSocketDebuggerUrl as string;
}

/** Types text into the focused field of the page the user currently sees in the desktop. */
export async function insertTextIntoActivePage(cdpPort: number, text: string): Promise<void> {
  await cdpSession(await visiblePageWs(cdpPort), [
    { method: "Input.insertText", params: { text: text.slice(0, MAX_INSERT_CHARS) } },
  ]);
}

/** Scrolls the page the user currently sees by about 80 % of its height. */
export async function scrollActivePage(cdpPort: number, direction: "up" | "down"): Promise<void> {
  const ws = await visiblePageWs(cdpPort);
  const [size] = (await cdpSession(ws, [
    { method: "Runtime.evaluate", params: { expression: "[innerWidth, innerHeight]", returnByValue: true } },
  ])) as { result?: { value?: number[] } }[];
  const [w, h] = size?.result?.value ?? [800, 600];
  await cdpSession(ws, [
    {
      method: "Input.dispatchMouseEvent",
      params: {
        type: "mouseWheel",
        x: Math.round(w / 2),
        y: Math.round(h / 2),
        deltaX: 0,
        deltaY: (direction === "down" ? 1 : -1) * Math.round(h * 0.8),
      },
    },
  ]);
}

function readJsonBody(req: IncomingMessage, maxBytes = 20_000): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > maxBytes) {
        // keep the connection: the app still gets a proper answer
        chunks.length = 0;
        reject(new Error("too_large"));
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
        resolve(parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {});
      } catch {
        reject(new Error("bad_json"));
      }
    });
    req.on("error", reject);
  });
}

export async function handlePocketBrowserTextRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL
): Promise<boolean> {
  const isText = parsedUrl.pathname === "/api/pocket/browser-desktop/text";
  const isScroll = parsedUrl.pathname === "/api/pocket/browser-desktop/scroll";
  const isRecord = parsedUrl.pathname === "/api/pocket/browser-desktop/record";
  if (!isText && !isScroll && !isRecord) return false;
  if ((req.method || "GET").toUpperCase() !== "POST") {
    sendJson(res, 405, { error: "method_not_allowed" });
    return true;
  }
  if (!isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "forbidden_origin" });
    return true;
  }
  if (!(await verifyHermesSession(req, config))) {
    sendJson(res, 401, { error: "unauthorized" });
    return true;
  }
  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "too_large";
    sendJson(res, tooLarge ? 413 : 400, { error: tooLarge ? "too_large" : "bad_request" });
    return true;
  }
  try {
    const id = String(body.id ?? "");
    if (!/^\d{2,5}$/.test(id) || !Object.hasOwn(deskMap(), id)) {
      sendJson(res, 400, { error: "bad_request" });
      return true;
    }
    if (isRecord) {
      const action = body.action === "start" ? "start" : body.action === "stop" ? "stop" : null;
      if (!action) {
        sendJson(res, 400, { error: "bad_request" });
        return true;
      }
      if (action === "start") {
        startRecording(Number(id));
        sendJson(res, 200, { ok: true });
      } else {
        const steps = stopRecording(Number(id));
        sendJson(res, 200, { ok: true, count: steps.length, steps: formatSteps(steps) });
      }
      return true;
    }
    if (isScroll) {
      const direction = body.direction === "up" ? "up" : body.direction === "down" ? "down" : null;
      if (!direction) {
        sendJson(res, 400, { error: "bad_request" });
        return true;
      }
      await scrollActivePage(Number(id), direction);
    } else {
      const text = typeof body.text === "string" ? body.text : "";
      if (!text) {
        sendJson(res, 400, { error: "bad_request" });
        return true;
      }
      await insertTextIntoActivePage(Number(id), text);
    }
    sendJson(res, 200, { ok: true });
  } catch (err) {
    sendJson(res, 502, { error: err instanceof Error ? err.message : "failed" });
  }
  return true;
}

function sendJson(res: ServerResponse, status: number, body: Record<string, unknown>) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

export async function handlePocketBrowserDesktopRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL,
  isPrivate: (profile: string) => boolean
): Promise<boolean> {
  if (parsedUrl.pathname !== "/api/pocket/browser-desktop") return false;
  if ((req.method || "GET").toUpperCase() !== "GET") {
    sendJson(res, 405, { error: "method_not_allowed" });
    return true;
  }
  if (!(await verifyHermesSession(req, config))) {
    sendJson(res, 401, { error: "unauthorized" });
    return true;
  }
  // `bots=a,b,c`: only which of them have a browser, for the search on Today (no live status).
  const botsParam = parsedUrl.searchParams.get("bots");
  if (botsParam !== null) {
    const names = botsParam.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 60);
    const bots = names.filter((name) => !isPrivate(name) && resolveBrowserDesktop(name, { isPrivate: false }).available);
    sendJson(res, 200, { ok: true, bots });
    return true;
  }
  const profile = (parsedUrl.searchParams.get("profile") || "").trim();
  const info = resolveBrowserDesktop(profile, { isPrivate: isPrivate(profile) });
  if (!info.available || !info.id) {
    sendJson(res, 200, info);
    return true;
  }
  // Live status for the bot profile: is the browser up and how many tabs are open?
  let online = false;
  let tabs = 0;
  let page: { host: string; title: string } | null = null;
  try {
    const r = await fetch(`http://127.0.0.1:${info.id}/json/list`, { signal: AbortSignal.timeout(1500) });
    const list = (await r.json()) as { type?: string; url?: string; title?: string }[];
    online = true;
    tabs = list.filter((t) => t.type === "page").length;
    page = describeCurrentPage(list);
  } catch {
    // container down
  }
  sendJson(res, 200, { ...info, online, tabs, page, recording: isRecording(Number(info.id)) });
  return true;
}
