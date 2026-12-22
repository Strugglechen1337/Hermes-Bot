import crypto from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import type { ServerConfig } from "./config.js";
import { isSameOriginRequest } from "./security.js";
import { verifyHermesSession } from "./push.js";

/**
 * Shared folder: one plain directory on the server that the user (via the app) and all bots
 * (via their normal file tools, path `~/hermes-shared`) can read and write.
 *
 * Security model:
 * - Only an authenticated Hermes session may use the API; writes also need a same-origin request.
 * - Every path is resolved inside the root; `..`, absolute paths, NUL bytes and symlink escapes are refused.
 * - Files are always served as attachments (images/PDF inline) with `nosniff` and a sandbox CSP,
 *   so an uploaded HTML file can never run with the app's origin.
 * - "Delete" moves to a hidden `.papierkorb` inside the root; nothing is destroyed by one tap.
 */

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const TRASH_DIR = ".papierkorb";
const MAX_NAME_LENGTH = 120;
const MAX_PATH_DEPTH = 6;

export function getSharedRoot(): string {
  const configured = process.env.HERMES_POCKET_SHARED_DIR?.trim();
  return configured ? path.resolve(configured) : path.join(os.homedir(), "hermes-shared");
}

export interface SharedEntry {
  name: string;
  path: string;
  type: "file" | "dir";
  size: number;
  modified: number;
}

/** Normalizes a user-given relative path ("a/b.txt"). Returns null if it is unsafe. */
export function cleanRelativePath(input: string): string | null {
  if (typeof input !== "string") return null;
  if (input.includes("\0") || input.includes("\\")) return null;
  const parts = input.split("/").filter((p) => p !== "");
  if (parts.length > MAX_PATH_DEPTH) return null;
  for (const part of parts) {
    if (part === "." || part === ".." || part.length > MAX_NAME_LENGTH) return null;
    if (part.startsWith(".")) return null; // hidden files (incl. trash) are not reachable
    if (/[<>:"|?*\u0000-\u001f]/.test(part)) return null;
  }
  return parts.join("/");
}

/** Resolves a clean relative path inside the root, rejecting symlinks (including dangling symlinks) that leave it. */
export function resolveInside(root: string, rel: string): string | null {
  const clean = cleanRelativePath(rel);
  if (clean === null) return null;
  const segments = clean.split("/").filter(Boolean);
  const target = path.join(root, ...segments);
  if (target !== root && !target.startsWith(root + path.sep)) return null;
  try {
    const realRoot = fs.realpathSync(root);
    // Reject any symlink component along the path — including dangling symlinks at the leaf
    let cur = root;
    for (const seg of segments) {
      cur = path.join(cur, seg);
      try {
        const lst = fs.lstatSync(cur);
        if (lst.isSymbolicLink()) return null;
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === "ENOENT") break;
        return null;
      }
    }
    let probe = target;
    while (!fs.existsSync(probe) && probe !== root) probe = path.dirname(probe);
    const realProbe = fs.realpathSync(probe);
    if (realProbe !== realRoot && !realProbe.startsWith(realRoot + path.sep)) return null;
  } catch {
    return null;
  }
  return target;
}

export function listFolder(root: string, rel: string): SharedEntry[] | null {
  const dir = resolveInside(root, rel);
  if (!dir) return null;
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return null;
  }
  const base = cleanRelativePath(rel) || "";
  const entries: SharedEntry[] = [];
  for (const name of names) {
    if (name.startsWith(".")) continue;
    try {
      const st = fs.lstatSync(path.join(dir, name));
      if (st.isSymbolicLink()) continue;
      if (!st.isFile() && !st.isDirectory()) continue;
      entries.push({
        name,
        path: base ? `${base}/${name}` : name,
        type: st.isDirectory() ? "dir" : "file",
        size: st.isDirectory() ? 0 : st.size,
        modified: Math.floor(st.mtimeMs),
      });
    } catch {
      /* ignore vanished entries */
    }
  }
  entries.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, "de") : a.type === "dir" ? -1 : 1));
  return entries;
}

export interface SharedSearchHit extends SharedEntry {
  /** Where the term was found. */
  match: "name" | "text";
  snippet?: string;
}

const TEXT_EXT = /\.(md|txt|csv|json)$/i;
const MAX_TEXT_SCAN_BYTES = 200 * 1024;

/** Searches file and folder names and the text of small text files, recursively, newest first. */
export function searchShared(root: string, query: string, limit = 40): SharedSearchHit[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const hits: SharedSearchHit[] = [];
  const walk = (dir: string, rel: string, depth: number) => {
    if (depth > MAX_PATH_DEPTH || hits.length >= limit * 3) return;
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (name.startsWith(".")) continue;
      const full = path.join(dir, name);
      let st: fs.Stats;
      try {
        st = fs.lstatSync(full);
      } catch {
        continue;
      }
      if (st.isSymbolicLink()) continue;
      const relPath = rel ? `${rel}/${name}` : name;
      const base: SharedEntry = {
        name,
        path: relPath,
        type: st.isDirectory() ? "dir" : "file",
        size: st.isDirectory() ? 0 : st.size,
        modified: Math.floor(st.mtimeMs),
      };
      if (name.toLowerCase().includes(q)) hits.push({ ...base, match: "name" });
      else if (st.isFile() && TEXT_EXT.test(name) && st.size <= MAX_TEXT_SCAN_BYTES) {
        try {
          const text = fs.readFileSync(full, "utf8");
          const at = text.toLowerCase().indexOf(q);
          if (at !== -1) {
            const from = Math.max(0, at - 40);
            hits.push({ ...base, match: "text", snippet: text.slice(from, at + q.length + 60).replace(/\s+/g, " ").trim() });
          }
        } catch {
          // unreadable file
        }
      }
      if (st.isDirectory()) walk(full, relPath, depth + 1);
    }
  };
  walk(root, "", 0);
  return hits.sort((a, b) => b.modified - a.modified).slice(0, limit);
}

/** Moves a file or folder into the hidden trash. Returns the new trash name or null. */
export function moveToTrash(root: string, rel: string): string | null {
  const clean = cleanRelativePath(rel);
  if (!clean) return null;
  const target = resolveInside(root, clean);
  if (!target || !fs.existsSync(target)) return null;
  const trash = path.join(root, TRASH_DIR);
  fs.mkdirSync(trash, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dest = path.join(trash, `${stamp}__${clean.replace(/\//g, "__")}`);
  fs.renameSync(target, dest);
  return path.basename(dest);
}

const INLINE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer | null> {
  const declared = Number(req.headers["content-length"] || 0);
  if (declared > limit) return null;
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > limit) return null;
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

export async function handlePocketFilesRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL
): Promise<boolean> {
  const method = (req.method || "GET").toUpperCase();
  if (!(await verifyHermesSession(req, config))) {
    sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }
  const root = getSharedRoot();
  fs.mkdirSync(root, { recursive: true });
  const rel = parsedUrl.searchParams.get("path") || "";

  const searchTerm = parsedUrl.searchParams.get("q");
  if (method === "GET" && searchTerm !== null) {
    sendJson(res, 200, { ok: true, results: searchShared(root, searchTerm) });
    return true;
  }

  if (method === "GET") {
    const target = resolveInside(root, rel);
    if (!target) {
      sendJson(res, 400, { error: "bad_path", detail: "Ungültiger Pfad." });
      return true;
    }
    let st: fs.Stats;
    try {
      st = fs.statSync(target);
    } catch {
      sendJson(res, 404, { error: "not_found" });
      return true;
    }
    if (st.isDirectory()) {
      const entries = listFolder(root, rel) ?? [];
      sendJson(res, 200, { ok: true, path: cleanRelativePath(rel) || "", entries, hint: "~/hermes-shared" });
      return true;
    }
    const ext = path.extname(target).toLowerCase();
    const inlineType = INLINE_TYPES[ext];
    const safeName = path.basename(target).replace(/[^\w.\- äöüÄÖÜß()]/g, "_");
    res.writeHead(200, {
      "Content-Type": inlineType || "application/octet-stream",
      "Content-Length": String(st.size),
      "Content-Disposition": `${inlineType ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(safeName)}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
    });
    const stream = fs.createReadStream(target);
    res.on("close", () => {
      if (!stream.destroyed) stream.destroy();
    });
    stream.on("error", () => {
      if (!res.writableEnded) res.destroy();
    });
    stream.pipe(res);
    return true;
  }

  if (!isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "forbidden_origin", detail: "Cross-Origin-Anfrage abgelehnt." });
    return true;
  }

  if (method === "PUT") {
    const clean = cleanRelativePath(rel);
    const target = clean ? resolveInside(root, clean) : null;
    if (!clean || !target) {
      sendJson(res, 400, { error: "bad_path", detail: "Ungültiger Dateiname." });
      return true;
    }
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
      sendJson(res, 409, { error: "is_directory" });
      return true;
    }
    const declared = Number(req.headers["content-length"] || 0);
    if (declared > MAX_UPLOAD_BYTES) {
      sendJson(res, 413, { error: "too_large", detail: "Datei ist größer als 50 MB." });
      return true;
    }
    // Stream upload to a temporary file and atomically rename so large files don't spike RAM or block the event loop
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmpTarget = path.join(path.dirname(target), `.upload-${process.pid}-${crypto.randomBytes(6).toString("hex")}.tmp`);
    const ws = fs.createWriteStream(tmpTarget, { mode: 0o664 });
    let writeErr: Error | null = null;
    ws.on("error", (err) => {
      writeErr = err;
    });
    let total = 0;
    let tooLarge = false;
    try {
      for await (const chunk of req) {
        if (writeErr) throw writeErr;
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buf.length;
        if (total > MAX_UPLOAD_BYTES) {
          tooLarge = true;
          break;
        }
        if (!ws.write(buf)) {
          await new Promise<void>((resolve, reject) => {
            const onDrain = () => {
              ws.off("error", onErr);
              resolve();
            };
            const onErr = (err: Error) => {
              ws.off("drain", onDrain);
              reject(err);
            };
            ws.once("drain", onDrain);
            ws.once("error", onErr);
          });
        }
      }
      if (writeErr) throw writeErr;
      await new Promise<void>((resolve, reject) => {
        const onFinish = () => {
          ws.off("error", onErr);
          resolve();
        };
        const onErr = (err: Error) => {
          ws.off("finish", onFinish);
          reject(err);
        };
        ws.once("finish", onFinish);
        ws.once("error", onErr);
        ws.end();
      });
      if (tooLarge) {
        fs.rmSync(tmpTarget, { force: true });
        sendJson(res, 413, { error: "too_large", detail: "Datei ist größer als 50 MB." });
        return true;
      }
      fs.renameSync(tmpTarget, target);
      sendJson(res, 200, { ok: true, path: clean, size: total });
      return true;
    } catch {
      ws.destroy();
      fs.rmSync(tmpTarget, { force: true });
      if (!res.headersSent) sendJson(res, 500, { error: "upload_failed", detail: "Upload fehlgeschlagen." });
      return true;
    }
  }

  if (method === "POST") {
    const raw = await readBody(req, 64 * 1024);
    let payload: { action?: string; path?: string } = {};
    try {
      payload = raw ? JSON.parse(raw.toString("utf8")) : {};
    } catch {
      sendJson(res, 400, { error: "bad_json" });
      return true;
    }
    const clean = cleanRelativePath(payload.path || "");
    if (!clean) {
      sendJson(res, 400, { error: "bad_path", detail: "Ungültiger Pfad." });
      return true;
    }
    if (payload.action === "mkdir") {
      const target = resolveInside(root, clean);
      if (!target) {
        sendJson(res, 400, { error: "bad_path" });
        return true;
      }
      fs.mkdirSync(target, { recursive: true, mode: 0o775 });
      sendJson(res, 200, { ok: true, path: clean });
      return true;
    }
    if (payload.action === "delete") {
      const moved = moveToTrash(root, clean);
      if (!moved) {
        sendJson(res, 404, { error: "not_found" });
        return true;
      }
      sendJson(res, 200, { ok: true });
      return true;
    }
    sendJson(res, 400, { error: "bad_action" });
    return true;
  }

  sendJson(res, 405, { error: "method_not_allowed" });
  return true;
}
