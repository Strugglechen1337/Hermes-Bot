import fs from "node:fs";
import zlib from "node:zlib";

/**
 * Compresses text assets (JS, CSS, HTML, SVG, JSON) once per file version and serves the result from memory.
 * The app's main script is ~540 KB raw but ~150 KB compressed, which is what a phone on mobile data or a
 * remote link actually downloads on every first load after an update.
 */

const COMPRESSIBLE = new Set([".js", ".mjs", ".css", ".html", ".json", ".webmanifest", ".svg"]);
const MIN_BYTES = 1024;
const MAX_CACHE_BYTES = 24 * 1024 * 1024;

export type Encoding = "br" | "gzip";

interface Entry {
  mtimeMs: number;
  size: number;
  body: Buffer;
}

const cache = new Map<string, Entry>();
let cacheBytes = 0;

export function isCompressible(ext: string, size: number): boolean {
  return COMPRESSIBLE.has(ext.toLowerCase()) && size >= MIN_BYTES;
}

/** Picks the best encoding the client accepts (brotli first), or null. */
export function pickEncoding(acceptEncoding: string | string[] | undefined): Encoding | null {
  const header = (Array.isArray(acceptEncoding) ? acceptEncoding.join(",") : acceptEncoding || "").toLowerCase();
  const accepts = (name: string): boolean => {
    for (const part of header.split(",")) {
      const [token, ...params] = part.trim().split(";");
      if (token !== name && token !== "*") continue;
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      if (!q || Number(q.slice(2)) > 0) return true;
    }
    return false;
  };
  if (accepts("br")) return "br";
  if (accepts("gzip")) return "gzip";
  return null;
}

/** Compressed bytes for a file, computed on first use and again only when the file changed. */
export function compressedFile(file: string, encoding: Encoding): Buffer | null {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch {
    return null;
  }
  const key = `${encoding}:${file}`;
  const hit = cache.get(key);
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit.body;
  let raw: Buffer;
  try {
    raw = fs.readFileSync(file);
  } catch {
    return null;
  }
  const body =
    encoding === "br"
      ? zlib.brotliCompressSync(raw, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length },
        })
      : zlib.gzipSync(raw, { level: 9 });
  if (hit) cacheBytes -= hit.body.length;
  if (cacheBytes + body.length > MAX_CACHE_BYTES) {
    cache.clear();
    cacheBytes = 0;
  }
  cache.set(key, { mtimeMs: stat.mtimeMs, size: stat.size, body });
  cacheBytes += body.length;
  return body;
}
