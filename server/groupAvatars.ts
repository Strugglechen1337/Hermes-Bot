import crypto from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import type { ServerConfig } from "./config.js";
import { getPushDataDir, verifyHermesSession } from "./push.js";
import { isSameOriginRequest } from "./security.js";

/**
 * Group pictures: one small JPEG per group room, kept in the app's own data folder
 * (`<data>/group-avatars/<sha1 of room id>.jpg`), so no Hermes change is needed.
 * Only JPEG bytes up to 400 KB are accepted (the app sends a 320x320 crop); the room id never touches a path.
 */

export const MAX_GROUP_AVATAR_BYTES = 400 * 1024;
const ROOM_ID_PATTERN = /^[\w.:@-]{1,120}$/;

export function getGroupAvatarDir(): string {
  return path.join(getPushDataDir(), "group-avatars");
}

export function groupAvatarFile(roomId: string, dir = getGroupAvatarDir()): string | null {
  if (!ROOM_ID_PATTERN.test(roomId)) return null;
  return path.join(dir, `${crypto.createHash("sha1").update(roomId).digest("hex")}.jpg`);
}

export function isJpeg(buf: Buffer): boolean {
  return buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

export function saveGroupAvatar(roomId: string, bytes: Buffer, dir = getGroupAvatarDir()): boolean {
  const file = groupAvatarFile(roomId, dir);
  if (!file || !isJpeg(bytes) || bytes.length > MAX_GROUP_AVATAR_BYTES) return false;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, bytes, { mode: 0o600 });
  return true;
}

export function deleteGroupAvatar(roomId: string, dir = getGroupAvatarDir()): void {
  const file = groupAvatarFile(roomId, dir);
  if (file) fs.rmSync(file, { force: true });
}

/** Version (mtime in ms) of the picture of each requested room, only for rooms that have one. */
export function groupAvatarVersions(roomIds: string[], dir = getGroupAvatarDir()): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of roomIds.slice(0, 200)) {
    const file = groupAvatarFile(id, dir);
    if (!file) continue;
    try {
      out[id] = Math.round(fs.statSync(file).mtimeMs);
    } catch {
      // none set
    }
  }
  return out;
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer | null> {
  if (Number(req.headers["content-length"] || 0) > limit) return null;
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

/**
 * GET ?id=<room>          -> the JPEG (404 if none)
 * GET ?ids=a,b,c          -> { versions: { a: 1700000000000 } }
 * PUT ?id=<room> (jpeg)   -> save
 * DELETE ?id=<room>       -> remove
 */
export async function handlePocketGroupAvatarsRoute(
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
  if (method !== "GET" && !isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "forbidden_origin", detail: "Cross-Origin-Anfrage abgelehnt." });
    return true;
  }

  const id = parsedUrl.searchParams.get("id") || "";

  if (method === "GET") {
    const ids = parsedUrl.searchParams.get("ids");
    if (ids !== null) {
      sendJson(res, 200, { ok: true, versions: groupAvatarVersions(ids.split(",").filter(Boolean)) });
      return true;
    }
    const file = groupAvatarFile(id);
    if (!file || !fs.existsSync(file)) {
      sendJson(res, 404, { error: "not_found" });
      return true;
    }
    const bytes = fs.readFileSync(file);
    res.writeHead(200, {
      "Content-Type": "image/jpeg",
      "Content-Length": String(bytes.length),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(bytes);
    return true;
  }

  if (method === "PUT") {
    const body = await readBody(req, MAX_GROUP_AVATAR_BYTES);
    if (!body || !saveGroupAvatar(id, body)) {
      sendJson(res, 400, { error: "bad_image", detail: "Bitte ein JPEG-Bild bis 400 KB senden." });
      return true;
    }
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (method === "DELETE") {
    deleteGroupAvatar(id);
    sendJson(res, 200, { ok: true });
    return true;
  }

  sendJson(res, 405, { error: "method_not_allowed" });
  return true;
}
