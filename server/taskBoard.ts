import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ServerConfig } from "./config.js";
import {
  accountKey,
  parseTasks,
  type Task,
  type Snapshot,
} from "../shared/board.js";
import { getPushDataDir, isBotPrivateOnServer } from "./push.js";
import { isSameOriginRequest } from "./security.js";

const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const maxBytes = 2 * 1024 * 1024;
type Update = { revision: string; items: Task[] };
// One synchronous read/compare/rename transaction in the single BFF process.
export function boardTransaction(
  dir: string,
  account: string,
  isPrivate: (bot: string) => boolean,
  update?: Update,
) {
  const file = path.join(dir, digest(account) + ".json");
  const existing = fs.existsSync(file)
    ? parseTasks(JSON.parse(fs.readFileSync(file, "utf8")))
    : [];
  const privacy = new Map<string, boolean>();
  const hidden = (t: Task) => {
    if (!privacy.has(t.bot)) privacy.set(t.bot, isPrivate(t.bot));
    return privacy.get(t.bot)!;
  };
  const snapshot = (items: Task[]): Snapshot => ({
    items,
    revision: digest(JSON.stringify(items)),
  });
  const current = snapshot(existing.filter((t) => !hidden(t)));
  if (!update) return { status: 200, body: current };
  if (update.revision !== current.revision)
    return { status: 409, body: current };
  const preserved = existing.filter(hidden);
  const reserved = new Set(preserved.map((t) => t.id));
  const blocked = update.items.filter((t) => hidden(t) || reserved.has(t.id));
  if (blocked.length > 0)
    return { status: 403, body: { error: "private_profile", ids: blocked.map((t) => t.id) } };
  const next = [...update.items, ...preserved];
  const json = JSON.stringify(next);
  if (next.length > 500 || Buffer.byteLength(json) > maxBytes)
    return { status: 413, body: { error: "board_full" } };
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    fs.writeFileSync(temp, json, { flag: "wx", mode: 0o600 });
    fs.renameSync(temp, file);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
  return { status: 200, body: snapshot(update.items) };
}

export async function handleBoard(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
) {
  const send = (status: number, body: unknown) => {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(body));
    return true;
  };
  if (req.method !== "GET" && req.method !== "POST")
    return send(405, { error: "method" });
  if (!isSameOriginRequest(req)) return send(403, { error: "origin" });
  if (!req.headers.cookie) return send(401, { error: "login" });
  let account = "";
  try {
    const me = await fetch(config.hermesBaseUrl + "/api/auth/me", {
      headers: { Cookie: req.headers.cookie, Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    if (me.ok) account = accountKey(await me.json());
  } catch {
    return send(503, { error: "auth_unavailable" });
  }
  if (!account) return send(401, { error: "login" });
  let update: Update | undefined;
  if (req.method === "POST") {
    if (req.headers["content-type"]?.split(";")[0] !== "application/json")
      return send(415, { error: "json" });
    try {
      let size = 0;
      const chunks: Buffer[] = [];
      for await (const part of req) {
        const chunk = Buffer.from(part);
        size += chunk.length;
        if (size > maxBytes) return send(413, { error: "board_full" });
        chunks.push(chunk);
      }
      const input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (input.account !== account)
        return send(403, { error: "account_changed" });
      update = { revision: input.revision, items: parseTasks(input.items) };
    } catch {
      return send(400, { error: "invalid_board" });
    }
  }
  try {
    const result = boardTransaction(
      path.join(getPushDataDir(), "boards"),
      account,
      isBotPrivateOnServer,
      update,
    );
    return send(result.status, { account, ...result.body });
  } catch {
    return send(500, { error: "board_storage" });
  }
}
