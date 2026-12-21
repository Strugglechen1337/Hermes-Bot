import fs from "node:fs";
import type { IncomingMessage } from "node:http";
import path from "node:path";

/**
 * Strict allowlist of Hermes HTTP endpoints proxied by Hermes Pocket.
 * Anything outside this list is refused with 404 so Hermes Pocket never becomes
 * an open reverse proxy to arbitrary upstream paths.
 */
const ALLOWED_HTTP_RULES: Array<{ methods: Set<string>; pattern: RegExp }> = [
  { methods: new Set(["GET"]), pattern: /^\/api\/status$/ },
  { methods: new Set(["GET"]), pattern: /^\/api\/auth\/providers$/ },
  { methods: new Set(["GET"]), pattern: /^\/api\/auth\/me$/ },
  { methods: new Set(["POST"]), pattern: /^\/auth\/password-login$/ },
  { methods: new Set(["POST"]), pattern: /^\/auth\/logout$/ },

  // Profiles & sessions
  { methods: new Set(["GET", "POST"]), pattern: /^\/api\/profiles$/ },
  { methods: new Set(["GET"]), pattern: /^\/api\/profiles\/active$/ },
  { methods: new Set(["GET"]), pattern: /^\/api\/profiles\/sessions$/ },
  { methods: new Set(["GET"]), pattern: /^\/api\/profiles\/sessions\/sidebar$/ },
  { methods: new Set(["PATCH", "DELETE"]), pattern: /^\/api\/profiles\/[^/]+$/ },
  { methods: new Set(["GET", "PUT"]), pattern: /^\/api\/profiles\/[^/]+\/soul$/ },
  { methods: new Set(["PUT"]), pattern: /^\/api\/profiles\/[^/]+\/(description|model)$/ },
  { methods: new Set(["GET"]), pattern: /^\/api\/sessions$/ },
  { methods: new Set(["GET"]), pattern: /^\/api\/sessions\/search$/ },
  { methods: new Set(["GET", "PATCH", "DELETE"]), pattern: /^\/api\/sessions\/[^/]+$/ },
  { methods: new Set(["GET"]), pattern: /^\/api\/sessions\/[^/]+\/messages$/ },
  { methods: new Set(["GET"]), pattern: /^\/api\/sessions\/[^/]+\/timeline$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/chat\/file-upload$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/audio\/transcribe$/ },

  // Models & AI providers
  { methods: new Set(["GET"]), pattern: /^\/api\/model\/(info|options|recommended-default)$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/model\/set$/ },

  // Sign in to AI providers with an account (device-code OAuth), e.g. a ChatGPT subscription
  { methods: new Set(["GET"]), pattern: /^\/api\/providers\/oauth$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/providers\/oauth\/[a-z0-9][a-z0-9-]{0,40}\/start$/ },
  { methods: new Set(["GET"]), pattern: /^\/api\/providers\/oauth\/[a-z0-9][a-z0-9-]{0,40}\/poll\/[A-Za-z0-9_-]{6,80}$/ },
  { methods: new Set(["DELETE"]), pattern: /^\/api\/providers\/oauth\/sessions\/[A-Za-z0-9_-]{6,80}$/ },
  { methods: new Set(["DELETE"]), pattern: /^\/api\/providers\/oauth\/[a-z0-9][a-z0-9-]{0,40}$/ },

  // Routines (cron)
  { methods: new Set(["GET", "POST"]), pattern: /^\/api\/cron\/jobs$/ },
  { methods: new Set(["GET"]), pattern: /^\/api\/cron\/delivery-targets$/ },
  { methods: new Set(["GET", "PUT", "DELETE"]), pattern: /^\/api\/cron\/jobs\/[^/]+$/ },
  { methods: new Set(["GET"]), pattern: /^\/api\/cron\/jobs\/[^/]+\/runs$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/cron\/jobs\/[^/]+\/(pause|resume|trigger|cancel)$/ },

  // Email & messaging platforms
  { methods: new Set(["GET"]), pattern: /^\/api\/messaging\/platforms$/ },
  { methods: new Set(["PUT"]), pattern: /^\/api\/messaging\/platforms\/[^/]+$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/messaging\/platforms\/[^/]+\/test$/ },

  // MCP servers & catalog (Hermes Connectors)
  { methods: new Set(["GET", "POST"]), pattern: /^\/api\/mcp\/servers$/ },
  { methods: new Set(["DELETE"]), pattern: /^\/api\/mcp\/servers\/[^/]+$/ },
  { methods: new Set(["PUT"]), pattern: /^\/api\/mcp\/servers\/[^/]+\/enabled$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/mcp\/servers\/[^/]+\/(test|auth)$/ },
  { methods: new Set(["GET"]), pattern: /^\/api\/mcp\/catalog$/ },
  { methods: new Set(["POST"]), pattern: /^\/api\/mcp\/catalog\/install$/ },
  { methods: new Set(["GET", "DELETE"]), pattern: /^\/api\/mcp\/oauth\/flows\/[^/]+$/ },
  { methods: new Set(["GET"]), pattern: /^\/api\/mcp\/oauth\/callback\/.+$/ },
];

export function isAllowedHermesPath(method: string, pathname: string): boolean {
  if (pathname.includes("..") || pathname.includes("\\") || pathname.includes("\0")) {
    return false;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  if (decoded.includes("..") || decoded.includes("\\") || decoded.includes("\0")) {
    return false;
  }
  // Reject percent-encoded path separators (%2f / %5c) that could cross route segments after upstream decoding
  if (/%2f|%5c/i.test(pathname)) {
    return false;
  }
  const upper = method.toUpperCase();
  return ALLOWED_HTTP_RULES.some(
    (rule) => rule.methods.has(upper) && rule.pattern.test(pathname) && rule.pattern.test(decoded)
  );
}

/**
 * Enforces Same-Origin protection for mutating browser requests to the BFF.
 * Mirrors Hermes's own cookie_origin_is_allowed semantics before forwarding.
 */
/**
 * Resolves a URL pathname strictly inside `staticDir`, blocking both `..` traversal,
 * sibling-prefix collisions (e.g. `dist` vs `dist-server`), and escaping symlinks.
 */
export function resolveStaticAssetPath(staticDir: string, rawPath: string): string | null {
  if (!rawPath || rawPath.includes("\0") || rawPath.includes("\\")) return null;
  let realStatic: string;
  try {
    realStatic = fs.realpathSync(staticDir);
  } catch {
    return null;
  }
  const relInput = rawPath.replace(/^\/+/, "") || "index.html";
  const candidate = path.resolve(realStatic, relInput);
  const rel = path.relative(realStatic, candidate);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    return null;
  }
  try {
    if (!fs.existsSync(candidate)) return null;
    const realTarget = fs.realpathSync(candidate);
    const realRel = path.relative(realStatic, realTarget);
    if (!realRel || realRel.startsWith("..") || path.isAbsolute(realRel)) {
      return null;
    }
    return fs.statSync(realTarget).isFile() ? realTarget : null;
  } catch {
    return null;
  }
}

export function isSameOriginRequest(req: IncomingMessage): boolean {
  const method = (req.method || "GET").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }

  const fetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return false;
  }

  const origin = req.headers.origin;
  const referer = req.headers.referer;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  if (host) {
    const expectedHost = String(Array.isArray(host) ? host[0] : host)
      .split(",")[0]
      .trim()
      .toLowerCase();
    if (origin) {
      try {
        if (new URL(origin).host.toLowerCase() !== expectedHost) {
          return false;
        }
      } catch {
        return false;
      }
    } else if (referer) {
      try {
        if (new URL(String(referer)).host.toLowerCase() !== expectedHost) {
          return false;
        }
      } catch {
        return false;
      }
    }
  }

  return true;
}

/**
 * Adapts upstream Set-Cookie headers for Hermes Pocket while preserving HttpOnly
 * and SameSite protection. Strips upstream Domain so cookies remain host-only
 * on the Hermes Pocket origin, and adjusts Secure based on actual client TLS.
 */
export function adaptSetCookieHeader(
  rawCookie: string,
  clientIsHttps: boolean
): string {
  const parts = rawCookie.split(";").map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return rawCookie;

  const [nameValue, ...attrs] = parts;
  const kept: string[] = [nameValue];
  let hasSameSite = false;
  let hasPath = false;

  for (const attr of attrs) {
    const lower = attr.toLowerCase();
    if (lower.startsWith("domain=")) {
      continue; // Keep host-only cookie on Hermes Pocket origin
    }
    if (lower === "secure") {
      continue; // Re-applied cleanly below according to clientIsHttps
    }
    if (lower.startsWith("path=")) {
      hasPath = true;
      kept.push("Path=/");
      continue;
    }
    if (lower.startsWith("samesite=")) {
      hasSameSite = true;
      kept.push(attr);
      continue;
    }
    kept.push(attr);
  }

  if (!hasPath) kept.push("Path=/");
  if (!hasSameSite) kept.push("SameSite=Lax");
  if (clientIsHttps) kept.push("Secure");

  return kept.join("; ");
}

export function isClientHttps(
  req: IncomingMessage,
  cookieSecure: "auto" | "true" | "false"
): boolean {
  if (cookieSecure === "true") return true;
  if (cookieSecure === "false") return false;
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
  if (forwardedProto) {
    return forwardedProto.split(",")[0].trim() === "https";
  }
  return Boolean((req.socket as { encrypted?: boolean } | undefined)?.encrypted);
}
