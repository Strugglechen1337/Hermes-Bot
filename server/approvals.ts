import crypto from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import type { ServerConfig } from "./config.js";
import { dispatchPushNotification, getPushBlockReason, getPushDataDir, isBotPushTokenRequest, recordBotPushSent, verifyHermesSession } from "./push.js";
import { isSameOriginRequest } from "./security.js";

/**
 * Approvals: a bot that needs the user's OK while it is not talking to them directly (a task from another bot, a
 * routine) asks with `bin/ask-approval`. The user gets a push and a card in the app; the decision then goes into
 * that bot's own chat as the user's message ("✅ Freigegeben: …"), so it really comes from the user and not from
 * another bot.
 */

export type ApprovalStatus = "pending" | "approved" | "declined";

export interface Approval {
  id: string;
  bot: string;
  title: string;
  detail: string;
  createdAt: number;
  status: ApprovalStatus;
  decidedAt?: number;
  keepOpen?: boolean;
}

const SAFE_BOT_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const KEEP = 60;
const PENDING_TTL_MS = 7 * 24 * 3600_000;
const DECIDED_SHOWN_MS = 24 * 3600_000;

function storeFile(dataDir = getPushDataDir()): string {
  return path.join(dataDir, "approvals.json");
}

export function loadApprovals(dataDir?: string): Approval[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(storeFile(dataDir), "utf8")) as unknown;
    return Array.isArray(parsed) ? (parsed as Approval[]).filter((a) => a && typeof a.id === "string") : [];
  } catch {
    return [];
  }
}

function saveApprovals(list: Approval[], dataDir?: string): void {
  const file = storeFile(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list.filter((a, i) => i >= list.length - KEEP || (a.status === "pending" && a.keepOpen === true)), null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

function clean(text: unknown, max: number): string {
  return typeof text === "string" ? text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
}

/** A new pending approval; the same open question from the same bot is not asked twice. */
export function createApproval(input: { bot: unknown; title: unknown; detail?: unknown; keepOpen?: boolean }, now = Date.now(), dataDir?: string): { approval: Approval; isNew: boolean } {
  const bot = clean(input.bot, 64);
  const title = clean(input.title, 120);
  const detail = clean(input.detail, 1500);
  if (!SAFE_BOT_RE.test(bot)) throw new Error("Unbekannter Bot.");
  if (!title) throw new Error("Titel fehlt.");
  const list = loadApprovals(dataDir);
  const open = list.find((a) => a.status === "pending" && a.bot === bot && a.title === title && (a.keepOpen === true || now - a.createdAt < PENDING_TTL_MS));
  if (open) {
    if (input.keepOpen === true && open.detail !== detail) throw new Error("Für den geänderten Vorschlag ist ein eindeutiger neuer Titel erforderlich.");
    if (input.keepOpen === true && open.keepOpen !== true) {
      open.keepOpen = true;
      saveApprovals(list, dataDir);
    }
    return { approval: open, isNew: false };
  }
  const approval: Approval = { id: crypto.randomBytes(8).toString("hex"), bot, title, detail, createdAt: now, status: "pending", ...(input.keepOpen === true ? { keepOpen: true } : {}) };
  saveApprovals([...list, approval], dataDir);
  return { approval, isNew: true };
}

/** Open ones (durable or not older than a week) and those decided in the last day, newest first. */
export function visibleApprovals(list: Approval[], now = Date.now()): Approval[] {
  return list
    .filter((a) => (a.status === "pending" ? (a.keepOpen === true || now - a.createdAt < PENDING_TTL_MS) : now - (a.decidedAt ?? 0) < DECIDED_SHOWN_MS))
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Most recently decided approvals (approved/declined) for the audit history list. */
export function recentDecidedApprovals(list: Approval[], limit = 10): Approval[] {
  return list
    .filter((a) => a.status !== "pending")
    .sort((a, b) => (b.decidedAt ?? b.createdAt) - (a.decidedAt ?? a.createdAt))
    .slice(0, limit);
}

export function decideApproval(id: string, decision: "approve" | "decline", now = Date.now(), dataDir?: string): Approval {
  const list = loadApprovals(dataDir);
  const item = list.find((a) => a.id === id);
  if (!item) throw new Error("Diese Freigabe gibt es nicht mehr.");
  if (item.status !== "pending") throw new Error("Diese Freigabe wurde schon entschieden.");
  item.status = decision === "approve" ? "approved" : "declined";
  item.decidedAt = now;
  saveApprovals([...list.filter((a) => a.id !== id), item], dataDir);
  return item;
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
    if (total > 16 * 1024) return {};
    chunks.push(buf);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * POST /api/pocket/approvals           { bot, title, detail }  (bot token from bin/ask-approval) -> { approval }
 * GET  /api/pocket/approvals                                    -> { approvals }
 * POST /api/pocket/approvals/<id>      { decision: approve|decline }  -> { approval }
 */
export async function handlePocketApprovalsRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig, pathname: string): Promise<boolean> {
  if (pathname !== "/api/pocket/approvals" && !pathname.startsWith("/api/pocket/approvals/")) return false;
  const method = (req.method || "GET").toUpperCase();

  if (pathname === "/api/pocket/approvals" && method === "POST" && isBotPushTokenRequest(req)) {
    const body = await readJsonBody(req);
    try {
      const { approval, isNew } = createApproval({ bot: body.bot, title: body.title, detail: body.detail, keepOpen: body.keepOpen === true });
      if (isNew && !getPushBlockReason(approval.bot)) {
        const stats = await dispatchPushNotification({
          title: "Freigabe nötig",
          body: approval.title,
          bot: approval.bot,
          tag: `approval-${approval.id}`,
        });
        if (stats.sent > 0) recordBotPushSent(approval.bot);
      }
      sendJson(res, 200, { ok: true, approval });
    } catch (err) {
      sendJson(res, 400, { error: "bad_request", detail: err instanceof Error ? err.message : "Ungültige Anfrage." });
    }
    return true;
  }

  if (!(await verifyHermesSession(req, config))) {
    sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }

  if (pathname === "/api/pocket/approvals") {
    if (method !== "GET") {
      sendJson(res, 405, { error: "method_not_allowed" });
      return true;
    }
    const all = loadApprovals();
    sendJson(res, 200, {
      ok: true,
      approvals: visibleApprovals(all),
      history: recentDecidedApprovals(all, 10),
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
  const id = pathname.slice("/api/pocket/approvals/".length);
  const body = await readJsonBody(req);
  const decision = body.decision === "approve" ? "approve" : body.decision === "decline" ? "decline" : null;
  if (!/^[a-f0-9]{16}$/.test(id) || !decision) {
    sendJson(res, 400, { error: "bad_request", detail: "Ungültige Entscheidung." });
    return true;
  }
  try {
    sendJson(res, 200, { ok: true, approval: decideApproval(id, decision) });
  } catch (err) {
    sendJson(res, 409, { error: "conflict", detail: err instanceof Error ? err.message : "Nicht möglich." });
  }
  return true;
}
