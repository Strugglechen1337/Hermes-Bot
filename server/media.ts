import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import type { ServerConfig } from "./config.js";
import { verifyHermesSession } from "./push.js";
import { getSharedRoot } from "./sharedFiles.js";

/**
 * Authenticated Hermes Media proxy (`/api/pocket/media?path=...`).
 *
 * Serves bot-generated files referenced via Hermes's native `MEDIA:/abs/path`
 * syntax directly into the chat UI (images, audio, video, documents) while
 * enforcing strict path & extension allowlists and blocking all sensitive
 * Hermes config/secret files.
 */

const MAX_MEDIA_BYTES = 50 * 1024 * 1024; // 50 MiB

const MIME_BY_EXT: Record<string, { mime: string; forceAttachment?: boolean }> = {
  // Images
  ".png": { mime: "image/png" },
  ".jpg": { mime: "image/jpeg" },
  ".jpeg": { mime: "image/jpeg" },
  ".webp": { mime: "image/webp" },
  ".gif": { mime: "image/gif" },
  ".avif": { mime: "image/avif" },
  // Audio
  ".mp3": { mime: "audio/mpeg" },
  ".wav": { mime: "audio/wav" },
  ".ogg": { mime: "audio/ogg" },
  ".opus": { mime: "audio/ogg" },
  ".m4a": { mime: "audio/mp4" },
  ".aac": { mime: "audio/aac" },
  // Video
  ".mp4": { mime: "video/mp4" },
  ".webm": { mime: "video/webm" },
  ".mov": { mime: "video/quicktime" },
  // Documents & files
  ".pdf": { mime: "application/pdf" },
  ".txt": { mime: "text/plain; charset=utf-8" },
  ".md": { mime: "text/markdown; charset=utf-8" },
  ".csv": { mime: "text/csv; charset=utf-8" },
  ".json": { mime: "application/json; charset=utf-8" },
  ".zip": { mime: "application/zip", forceAttachment: true },
  ".html": { mime: "text/plain; charset=utf-8", forceAttachment: true },
  ".svg": { mime: "application/octet-stream", forceAttachment: true },
};

const BLOCKED_SEGMENTS = new Set([
  ".papierkorb",
  ".git",
  ".ssh",
  "vault",
  "logs",
  "sessions",
  "memories",
  "cron",
  "pairing",
  // v4.58.4: copies of auth.json and config live here (pre-update snapshots).
  "state-snapshots",
]);

const BLOCKED_BASENAME_RE =
  /^(?:\.env(?:\..*)?|config\.ya?ml|profile\.ya?ml|state\.db.*|projects\.db.*|auth.*|log_hash_salt|.*\.key|.*\.pem|.*\.sqlite.*|.*\.db.*|.*\.lock)$/i;

/**
 * v4.58.4: login material anywhere in the name, e.g. `google_token.json`, `google_client_secret.json`,
 * `nous_auth.json`, `oauth_pending.json`. A bot's `MEDIA:` line must never put these on screen.
 */
const SECRET_NAME_RE = /(?:token|secret|credential|passw|oauth|cookie|(?:^|[._-])auth(?:[._-]|$)|api[._-]?key|private[._-]?key)/i;

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(payload));
}

function isInsideRoot(realFile: string, rootDir: string): boolean {
  let realRoot: string;
  try {
    realRoot = fs.realpathSync(rootDir);
  } catch {
    return false;
  }
  const rel = path.relative(realRoot, realFile);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export interface ResolvedMediaFile {
  ok: true;
  realPath: string;
  filename: string;
  mime: string;
  size: number;
  forceAttachment: boolean;
}

export interface RejectedMediaFile {
  ok: false;
  status: number;
  error: string;
}

export function resolveSafeMediaFile(
  rawPath: string,
  options?: { hermesHome?: string; extraAllowedRoots?: string[] }
): ResolvedMediaFile | RejectedMediaFile {
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes("\0") || !path.isAbsolute(trimmed)) {
    return { ok: false, status: 400, error: "invalid_path" };
  }

  let realPath: string;
  try {
    realPath = fs.realpathSync(trimmed);
  } catch {
    return { ok: false, status: 404, error: "not_found" };
  }

  const hermesHome =
    options?.hermesHome ||
    process.env.HERMES_HOME?.trim() ||
    path.join(os.homedir(), ".hermes");
  // The shared folder is where bots file their results; the chat links to those files.
  const allowedRoots = [hermesHome, os.tmpdir(), getSharedRoot(), ...(options?.extraAllowedRoots || [])];

  if (!allowedRoots.some((root) => isInsideRoot(realPath, root))) {
    return { ok: false, status: 403, error: "forbidden_path" };
  }

  const normalizedSegments = realPath.split(path.sep).filter(Boolean);
  for (const seg of normalizedSegments) {
    if (BLOCKED_SEGMENTS.has(seg.toLowerCase())) {
      return { ok: false, status: 403, error: "forbidden_path" };
    }
  }

  const filename = path.basename(realPath);
  if (BLOCKED_BASENAME_RE.test(filename) || SECRET_NAME_RE.test(filename)) {
    return { ok: false, status: 403, error: "forbidden_file" };
  }

  const ext = path.extname(filename).toLowerCase();
  const typeInfo = MIME_BY_EXT[ext];
  if (!typeInfo) {
    return { ok: false, status: 403, error: "unsupported_media_type" };
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(realPath);
  } catch {
    return { ok: false, status: 404, error: "not_found" };
  }
  if (!stat.isFile()) {
    return { ok: false, status: 404, error: "not_found" };
  }
  if (stat.size > MAX_MEDIA_BYTES) {
    return { ok: false, status: 413, error: "file_too_large" };
  }

  return {
    ok: true,
    realPath,
    filename,
    mime: typeInfo.mime,
    size: stat.size,
    forceAttachment: Boolean(typeInfo.forceAttachment),
  };
}

function sanitizeHeaderFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "file";
}

export interface ProfileMediaGalleryItem {
  path: string;
  filename: string;
  kind: "image" | "audio" | "video" | "file";
  mime: string;
  size: number;
  mtimeMs: number;
  src: string;
  downloadUrl: string;
}

const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const GALLERY_SUBDIRS = ["cache", "image_cache", "audio_cache", "workspace", "assets", "plans"];

/** Hermes' own working files under `cache/` (shortened tool output, packages, browser state): never the bot's results. */
const INTERNAL_CACHE_DIRS = new Set([
  "browser",
  "browser-use",
  "citations",
  "delegation",
  "gateway_skills",
  "plugin-update-locks",
  "pruned",
  "spillover",
  "terminal-output",
  "uv",
  "web",
]);
/** Folders under `cache/` where bots and uploads put files meant for the user; elsewhere text files are internal notes. */
const RESULT_CACHE_DIRS = new Set(["documents", "generated", "images", "scratch"]);
const TEXT_FILE_RE = /\.(?:json|txt|md|csv|html)$/i;
/** Safety stop for a huge folder. Far above `limit`, because only the full list can be sorted newest first. */
const MAX_GALLERY_SCAN = 5000;

/** `segments`: the path below `cache/`, file name last. */
function isInternalCacheFile(segments: string[]): boolean {
  const name = segments[segments.length - 1];
  const folder = segments.length > 1 ? segments[0].toLowerCase() : "";
  if (INTERNAL_CACHE_DIRS.has(folder)) return true;
  if (!TEXT_FILE_RE.test(name)) return false;
  // Next to a picture a .json only holds its settings; as an upload it is a real document.
  if (/\.json$/i.test(name)) return folder !== "documents";
  return !RESULT_CACHE_DIRS.has(folder);
}

function classifyMimeKind(mime: string): ProfileMediaGalleryItem["kind"] {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  return "file";
}

/**
 * Lists bot-generated media & downloadable files inside a Hermes profile's
 * safe working/cache directories, newest first (capped at 80 entries). Hermes' own cache files stay out.
 */
export function listProfileMediaFiles(
  profileName: string,
  options?: { hermesHome?: string; limit?: number }
): ProfileMediaGalleryItem[] {
  const clean = profileName.trim();
  if (!clean || !SAFE_PROFILE_NAME_RE.test(clean)) return [];

  const hermesHome =
    options?.hermesHome ||
    process.env.HERMES_HOME?.trim() ||
    path.join(os.homedir(), ".hermes");
  const profileDir =
    clean === "default" ? hermesHome : path.join(hermesHome, "profiles", clean);
  if (!fs.existsSync(profileDir)) return [];

  const limit = Math.min(Math.max(options?.limit ?? 80, 1), 200);
  const items: ProfileMediaGalleryItem[] = [];
  const seen = new Set<string>();

  const cacheDir = path.join(profileDir, "cache");
  const walk = (dir: string, depth: number) => {
    if (depth > 4 || items.length >= MAX_GALLERY_SCAN) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (BLOCKED_SEGMENTS.has(entry.name.toLowerCase())) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (dir === cacheDir && INTERNAL_CACHE_DIRS.has(entry.name.toLowerCase())) continue;
        walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        const inCache = path.relative(cacheDir, fullPath);
        if (!inCache.startsWith("..") && isInternalCacheFile(inCache.split(path.sep))) continue;
        const resolved = resolveSafeMediaFile(fullPath, { hermesHome });
        if (!resolved.ok || seen.has(resolved.realPath)) continue;
        // Skip tiny internal cache placeholders (< 64 bytes) and bot avatar files
        if (resolved.size < 64) continue;
        if (entry.name.toLowerCase().startsWith("avatar.")) continue;
        seen.add(resolved.realPath);
        let mtimeMs = 0;
        try {
          mtimeMs = fs.statSync(resolved.realPath).mtimeMs;
        } catch {
          mtimeMs = 0;
        }
        const encoded = encodeURIComponent(resolved.realPath);
        items.push({
          path: resolved.realPath,
          filename: resolved.filename,
          kind: classifyMimeKind(resolved.mime),
          mime: resolved.mime,
          size: resolved.size,
          mtimeMs,
          src: `/api/pocket/media?path=${encoded}`,
          downloadUrl: `/api/pocket/media?path=${encoded}&download=1`,
        });
      }
    }
  };

  for (const sub of GALLERY_SUBDIRS) {
    const target = path.join(profileDir, sub);
    if (fs.existsSync(target)) {
      walk(target, 0);
    }
  }

  items.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return items.slice(0, limit);
}

export async function handlePocketMediaRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL
): Promise<boolean> {
  if (parsedUrl.pathname !== "/api/pocket/media" && parsedUrl.pathname !== "/api/pocket/media/list") {
    return false;
  }

  const method = (req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    sendJson(res, 405, { error: "method_not_allowed" });
    return true;
  }

  const authenticated = await verifyHermesSession(req, config);
  if (!authenticated) {
    sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }

  if (parsedUrl.pathname === "/api/pocket/media/list") {
    const profile = parsedUrl.searchParams.get("profile")?.trim() || "";
    if (!profile || !SAFE_PROFILE_NAME_RE.test(profile)) {
      sendJson(res, 400, { error: "invalid_profile" });
      return true;
    }
    const items = listProfileMediaFiles(profile);
    sendJson(res, 200, { ok: true, profile, items });
    return true;
  }

  const requestedPath = parsedUrl.searchParams.get("path") || "";
  const resolved = resolveSafeMediaFile(requestedPath);
  if (!resolved.ok) {
    sendJson(res, resolved.status, { error: resolved.error });
    return true;
  }

  const forceDownload =
    resolved.forceAttachment || parsedUrl.searchParams.get("download") === "1";
  const safeName = sanitizeHeaderFilename(resolved.filename);
  const baseHeaders: Record<string, string | number> = {
    "Content-Type": resolved.mime,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=300",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `${forceDownload ? "attachment" : "inline"}; filename="${safeName}"`,
  };

  const pipeFile = (stream: fs.ReadStream) => {
    res.on("close", () => {
      if (!stream.destroyed) stream.destroy();
    });
    stream.on("error", () => {
      if (!res.headersSent) {
        sendJson(res, 404, { error: "not_found" });
      } else if (!res.writableEnded) {
        res.destroy();
      }
    });
    stream.pipe(res);
  };

  const rangeHeader = typeof req.headers.range === "string" ? req.headers.range.trim() : "";
  const rangeMatch = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);

  if (rangeMatch && resolved.size > 0) {
    const rawStart = rangeMatch[1];
    const rawEnd = rangeMatch[2];
    let start: number;
    let end: number;
    if (!rawStart && !rawEnd) {
      // Malformed "bytes=-"
      res.writeHead(416, { "Content-Range": `bytes */${resolved.size}` });
      res.end();
      return true;
    } else if (!rawStart) {
      // RFC 9110 suffix-byte-range-spec: "bytes=-N" means the last N bytes (used by iOS AVPlayer/Safari)
      const suffixLen = Number.parseInt(rawEnd, 10);
      if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
        res.writeHead(416, { "Content-Range": `bytes */${resolved.size}` });
        res.end();
        return true;
      }
      start = Math.max(0, resolved.size - suffixLen);
      end = resolved.size - 1;
    } else {
      start = Number.parseInt(rawStart, 10);
      end = rawEnd ? Math.min(Number.parseInt(rawEnd, 10), resolved.size - 1) : resolved.size - 1;
    }
    if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start > end || start >= resolved.size) {
      res.writeHead(416, { "Content-Range": `bytes */${resolved.size}` });
      res.end();
      return true;
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      ...baseHeaders,
      "Content-Range": `bytes ${start}-${end}/${resolved.size}`,
      "Content-Length": chunkSize,
    });
    if (method === "HEAD") {
      res.end();
      return true;
    }
    pipeFile(fs.createReadStream(resolved.realPath, { start, end }));
    return true;
  }

  res.writeHead(200, {
    ...baseHeaders,
    "Content-Length": resolved.size,
  });
  if (method === "HEAD") {
    res.end();
    return true;
  }
  pipeFile(fs.createReadStream(resolved.realPath));
  return true;
}
