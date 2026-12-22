import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ServerConfig } from "./config.js";
import { verifyHermesSession } from "./push.js";
import { previewLine } from "./botChat.js";

const execFileAsync = promisify(execFile);

/**
 * The newest visible message per group room for the group list ("Mia: Gefunden!", "Du: …"), read from the
 * main bot's store where Hermes keeps the room events. Silent turns, reactions-only turns and the app's
 * hidden reaction notes are skipped.
 */

export interface GroupPreview {
  text: string;
  at: number;
}

interface RoomEventRow {
  room_id?: string;
  kind?: string;
  actor_json?: string | null;
  payload_json?: string | null;
  payload_text?: string | null;
  created_at?: number | string | null;
}

function parse(json: string | null | undefined): Record<string, unknown> {
  if (!json) return {};
  try {
    const v = JSON.parse(json) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function firstWord(name: string): string {
  const w = name.trim().split(/[-_\s]/)[0] || name;
  return w.charAt(0).toUpperCase() + w.slice(1);
}

/** Rows newest first → one preview per room. */
export function previewsFromRows(rows: RoomEventRow[]): Record<string, GroupPreview> {
  const out: Record<string, GroupPreview> = {};
  for (const row of rows) {
    const room = row.room_id || "";
    if (!room || out[room]) continue;
    // "message" in older Hermes builds, now "message.user" / "message.member"; room.activity, turn.* etc. are not
    if (row.kind && row.kind !== "message" && row.kind !== "chat.message" && !row.kind.startsWith("message.")) continue;
    const raw =
      typeof row.payload_text === "string" && row.payload_text.length > 0
        ? row.payload_text
        : ([parse(row.payload_json).text, parse(row.payload_json).body, parse(row.payload_json).content].find(
            (v) => typeof v === "string"
          ) as string | undefined);
    const text = (raw || "").trim();
    if (
      !text ||
      /^(?:\[SILENT\]|\[?NO_REPLY\]?)$/i.test(text) ||
      /^\[REAKTION\]/.test(text) ||
      /^\[(?:CONTEXT COMPACTION|PRIOR CONTEXT)\b/i.test(text) ||
      /---\s*END OF CONTEXT SUMMARY\s*[—–-]/i.test(text)
    ) continue;
    if (!text.replace(/\[REACT:[^\]]*\]/gi, "").trim()) continue;
    const actor = parse(row.actor_json);
    const kind = String(actor.kind || actor.type || actor.role || "").toLowerCase();
    const isUser = kind === "user" || kind === "human" || actor.is_human === true;
    const line = previewLine(isUser ? "user" : "assistant", text);
    if (!line) continue;
    const sender = isUser
      ? ""
      : firstWord(String(actor.display_name || actor.name || actor.profile || "Bot"));
    const at = Number(row.created_at) || 0;
    out[room] = { text: isUser ? line : `${sender}: ${line}`, at: at > 1e12 ? at / 1000 : at };
  }
  return out;
}

export async function readGroupPreviews(hermesHome = process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes")) {
  // The newest rows of every room, so one busy room never pushes a quiet one out of the list.
  const sql =
    "SELECT room_id, kind, actor_json, " +
    "substr(COALESCE(json_extract(payload_json,'$.text'), json_extract(payload_json,'$.body'), json_extract(payload_json,'$.content'), ''), 1, 600) AS payload_text, " +
    "created_at FROM (SELECT rowid AS rid, room_id, kind, actor_json, payload_json, created_at, " +
    "ROW_NUMBER() OVER (PARTITION BY room_id ORDER BY rowid DESC) AS n FROM hosted_room_events " +
    "WHERE kind IS NULL OR kind IN ('', 'message', 'chat.message') OR kind LIKE 'message.%') " +
    "WHERE n <= 30 ORDER BY rid DESC LIMIT 3000;";
  try {
    const { stdout } = await execFileAsync(
      "sqlite3",
      ["-readonly", "-cmd", ".timeout 2000", "-json", path.join(hermesHome, "state.db"), sql],
      {
        timeout: 3000,
        maxBuffer: 2 * 1024 * 1024,
      }
    );
    const rows = JSON.parse((stdout || "").trim() || "[]") as RoomEventRow[];
    return previewsFromRows(Array.isArray(rows) ? rows : []);
  } catch {
    return {};
  }
}

export async function handlePocketGroupPreviewsRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig) {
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
  send(200, { ok: true, previews: await readGroupPreviews() });
  return true;
}
