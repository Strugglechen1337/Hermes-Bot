import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import type { IncomingMessage, ServerResponse } from "node:http";
import net from "node:net";
import type { ServerConfig } from "./config.js";
import { verifyHermesSession } from "./push.js";

/**
 * Link previews for shopping/search results in chat: the server fetches the page (never the phone),
 * reads the picture and title from its meta tags and returns just those. Private, loopback and link-local
 * addresses are refused (also after redirects), the body is capped and results are cached for 6 hours.
 */

export interface LinkPreview {
  image: string | null;
  title: string | null;
  site: string | null;
}

const CACHE_TTL_MS = 6 * 3600_000;
const MAX_CACHE = 300;
const MAX_BYTES = 600 * 1024;
const MAX_REDIRECTS = 3;
const cache = new Map<string, { at: number; value: LinkPreview }>();

export function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l === "::1" || l === "::" || /^0*:0*:0*:0*:0*:0*:0*:[01]$/.test(l)) return true;
    // IPv6 link-local (fe80::/10 => fe80..febf), ULA (fc00::/7), multicast (ff00::/8)
    if (/^fe[89ab][0-9a-f]:/.test(l) || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("ff")) return true;
    // IPv4-mapped IPv6 in dotted-decimal form (::ffff:127.0.0.1)
    const mappedDot = l.match(/^(?:0*:)*::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mappedDot) return isPrivateAddress(mappedDot[1]);
    // IPv4-mapped IPv6 in canonical hex form as normalized by Node's URL parser (::ffff:7f00:1)
    const mappedHex = l.match(/^(?:0*:)*::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
      const hi = Number.parseInt(mappedHex[1], 16);
      const lo = Number.parseInt(mappedHex[2], 16);
      return isPrivateAddress(`${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`);
    }
    // 6to4 (2002::/16) embedding an IPv4 address
    const sixToFour = l.match(/^2002:([0-9a-f]{1,4}):([0-9a-f]{1,4}):/);
    if (sixToFour) {
      const hi = Number.parseInt(sixToFour[1], 16);
      const lo = Number.parseInt(sixToFour[2], 16);
      return isPrivateAddress(`${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`);
    }
    return false;
  }
  return true;
}

/** The address to connect to: checked to be public here and then used for the connection itself (no second lookup). */
async function resolvePublic(url: URL): Promise<{ address: string; family: number } | null> {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("scheme");
  if (url.username || url.password) throw new Error("credentials");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const literal = net.isIP(host);
  if (literal) {
    if (isPrivateAddress(host)) throw new Error("private");
    return { address: host, family: literal };
  }
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new Error("private");
  const addrs = await dns.lookup(host, { all: true });
  if (addrs.length === 0 || addrs.some((a) => isPrivateAddress(a.address))) throw new Error("private");
  return { address: addrs[0].address, family: addrs[0].family };
}

interface RawResponse {
  status: number;
  location: string | null;
  contentType: string;
  body: Buffer;
}

function getOnce(url: URL, pinned: { address: string; family: number }): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const lookup = ((_host: string, opts: { all?: boolean } | undefined, cb: (...a: unknown[]) => void) =>
      opts && opts.all ? cb(null, [{ address: pinned.address, family: pinned.family }]) : cb(null, pinned.address, pinned.family)) as never;
    const chunks: Buffer[] = [];
    let total = 0;
    let finished = false;
    let status = 0;
    let location: string | null = null;
    let contentType = "";
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(wallTimer);
      resolve({ status, location, contentType, body: Buffer.concat(chunks) });
    };
    const req = mod.request(
      {
        protocol: url.protocol,
        hostname: url.hostname.replace(/^\[|\]$/g, ""),
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        lookup,
        timeout: 6000,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)",
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "de,en;q=0.8",
          "Accept-Encoding": "identity",
        },
      },
      (res) => {
        status = res.statusCode || 0;
        location = typeof res.headers.location === "string" ? res.headers.location : null;
        contentType = String(res.headers["content-type"] || "");
        if (status >= 300 && status < 400) {
          res.resume();
          finish();
          return;
        }
        res.on("data", (c: Buffer) => {
          chunks.push(c);
          total += c.length;
          if (total >= MAX_BYTES) {
            finish();
            res.destroy();
          }
        });
        res.on("end", finish);
        res.on("error", finish);
        res.on("close", finish);
      }
    );
    const wallTimer = setTimeout(() => {
      req.destroy(new Error("timeout"));
    }, 8000);
    wallTimer.unref?.();
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (err) => {
      clearTimeout(wallTimer);
      if (!finished) {
        finished = true;
        reject(err);
      }
    });
    req.end();
  });
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/\s+/g, " ")
    .trim();
}

/** Reads `og:` / `twitter:` meta tags and `<title>` out of an HTML head. */
export function parsePreview(html: string, baseUrl: string): LinkPreview {
  const head = html.slice(0, 200_000);
  const metas = new Map<string, string>();
  for (const tag of head.match(/<meta\b[^>]*>/gi) || []) {
    const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    const val = tag.match(/\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i);
    if (key && val && !metas.has(key)) metas.set(key, decodeEntities(val[1] ?? val[2] ?? ""));
  }
  const rawImage = metas.get("og:image:secure_url") || metas.get("og:image") || metas.get("twitter:image") || null;
  let image: string | null = null;
  if (rawImage) {
    try {
      const u = new URL(rawImage, baseUrl);
      if (u.protocol === "https:" || u.protocol === "http:") image = u.toString();
    } catch {
      image = null;
    }
  }
  const title = metas.get("og:title") || metas.get("twitter:title") || decodeEntities(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "") || null;
  return { image, title: title ? title.slice(0, 160) : null, site: metas.get("og:site_name") || null };
}

export async function fetchLinkPreview(rawUrl: string): Promise<LinkPreview | null> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const key = url.toString();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  let value: LinkPreview = { image: null, title: null, site: null };
  try {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const pinned = await resolvePublic(current);
      if (!pinned) break;
      const res = await getOnce(current, pinned);
      if (res.status >= 300 && res.status < 400 && res.location) {
        current = new URL(res.location, current);
        continue;
      }
      if (res.status < 200 || res.status >= 300 || !res.contentType.toLowerCase().includes("html")) break;
      value = parsePreview(res.body.toString("utf8"), current.toString());
      break;
    }
  } catch {
    // unreachable or refused: an empty preview is cached briefly below
  }
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: value.image || value.title ? Date.now() : Date.now() - CACHE_TTL_MS + 10 * 60_000, value });
  return value;
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, max-age=600" });
  res.end(JSON.stringify(payload));
}

/** GET ?url=<http(s) link> -> { image, title, site } */
export async function handlePocketLinkPreviewRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL
): Promise<boolean> {
  if ((req.method || "GET").toUpperCase() !== "GET") {
    sendJson(res, 405, { error: "method_not_allowed" });
    return true;
  }
  if (!(await verifyHermesSession(req, config))) {
    sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }
  const preview = await fetchLinkPreview(parsedUrl.searchParams.get("url") || "");
  if (!preview) {
    sendJson(res, 400, { error: "bad_url" });
    return true;
  }
  sendJson(res, 200, { ok: true, ...preview });
  return true;
}
