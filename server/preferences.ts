import crypto from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import type { ServerConfig } from "./config.js";
import { getPushDataDir, verifyHermesSession } from "./push.js";
import { isSameOriginRequest } from "./security.js";

/**
 * Multi-device UI preferences persisted on the Hermes Pocket BFF server
 * (`.data/ui-preferences.json`, mode 0600):
 * - `hiddenProfiles`: bots hidden from the main list across all devices
 * - `vaultPinHash`: SHA-256 hash of the Private Vault PIN (never plaintext)
 *
 * All reads and writes require a valid authenticated Hermes session cookie.
 */

export interface QuickPromptItem {
  label: string;
  prompt: string;
}

export interface ApprovalRuleItem {
  id: string;
  match: string;
  action: "allow" | "ask";
  profile?: string;
}

export interface PocketUiPreferences {
  hiddenProfiles: string[];
  approvalRules: ApprovalRuleItem[];
  vaultPinHash: string | null;
  quickPrompts: Record<string, QuickPromptItem[]>;
  /** Notifications show only "Neue Nachricht" instead of the message text. */
  hidePushPreview: boolean;
  /** Briefings & Seiten from before the current month are deleted automatically (default on). */
  pagesMonthlyCleanup: boolean;
  /** Saved chat wallpapers (the pictures live in the group-avatar store as `bg:<id>`). */
  chatThemes: { id: string; name: string }[];
  /** Id of the saved wallpaper that is currently active (the picture itself is `bg:chat`). */
  activeChatTheme: string | null;
  updatedAt: number;
}

const PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const PIN_HASH_RE = /^(?:[a-f0-9]{64}|fnv1a:[a-f0-9]{1,16})$/i;

function getPrefsPath(): string {
  return path.join(getPushDataDir(), "ui-preferences.json");
}

function normalizeHiddenProfiles(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .filter((x): x is string => typeof x === "string")
        .map((x) => x.trim())
        .filter((x) => x !== "default" && PROFILE_NAME_RE.test(x))
    )
  ).slice(0, 100);
}

function normalizeApprovalRules(raw: unknown): ApprovalRuleItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ApprovalRuleItem[] = [];
  for (const x of raw.slice(0, 50)) {
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>;
    const match = typeof r.match === "string" ? r.match.trim().slice(0, 80) : "";
    const id = typeof r.id === "string" ? r.id.slice(0, 40) : "";
    if (!match || !id || (r.action !== "allow" && r.action !== "ask")) continue;
    const profile = typeof r.profile === "string" && PROFILE_NAME_RE.test(r.profile) ? r.profile : undefined;
    out.push({ id, match, action: r.action, ...(profile ? { profile } : {}) });
  }
  return out;
}

function normalizePinHash(raw: unknown): string | null {
  if (raw === null || raw === "") return null;
  if (typeof raw === "string" && PIN_HASH_RE.test(raw.trim())) {
    return raw.trim();
  }
  return null;
}

function normalizeQuickPrompts(raw: unknown): Record<string, QuickPromptItem[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, QuickPromptItem[]> = {};
  for (const [bot, list] of Object.entries(raw as Record<string, unknown>).slice(0, 30)) {
    if (!PROFILE_NAME_RE.test(bot) || !Array.isArray(list)) continue;
    const cleaned = list
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
      .map((x) => ({
        label: typeof x.label === "string" ? x.label.trim().slice(0, 40) : "",
        prompt: typeof x.prompt === "string" ? x.prompt.trim().slice(0, 300) : "",
      }))
      .filter((x) => x.label && x.prompt)
      .slice(0, 8);
    if (cleaned.length > 0) out[bot] = cleaned;
  }
  return out;
}

export function normalizeThemeId(raw: unknown): string | null {
  return typeof raw === "string" && /^[a-z0-9]{6,16}$/.test(raw) ? raw : null;
}

export function normalizeChatThemes(raw: unknown): { id: string; name: string }[] {
  if (!Array.isArray(raw)) return [];
  const out: { id: string; name: string }[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { id, name } = item as { id?: unknown; name?: unknown };
    if (typeof id !== "string" || !/^[a-z0-9]{6,16}$/.test(id) || out.some((t) => t.id === id)) continue;
    out.push({ id, name: (typeof name === "string" ? name : "Hintergrund").replace(/\s+/g, " ").trim().slice(0, 40) || "Hintergrund" });
    if (out.length >= 12) break;
  }
  return out;
}

export function loadServerUiPreferences(): PocketUiPreferences {
  const filePath = getPrefsPath();
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>;
      return {
        hiddenProfiles: normalizeHiddenProfiles(parsed.hiddenProfiles),
        approvalRules: normalizeApprovalRules(parsed.approvalRules),
        vaultPinHash: normalizePinHash(parsed.vaultPinHash),
        quickPrompts: normalizeQuickPrompts(parsed.quickPrompts),
        hidePushPreview: parsed.hidePushPreview === true,
        pagesMonthlyCleanup: parsed.pagesMonthlyCleanup !== false,
        chatThemes: normalizeChatThemes(parsed.chatThemes),
        activeChatTheme: normalizeThemeId(parsed.activeChatTheme),
        updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
      };
    }
  } catch {
    // Fall back to empty defaults
  }
  return { hiddenProfiles: [], approvalRules: [], vaultPinHash: null, quickPrompts: {}, hidePushPreview: false, pagesMonthlyCleanup: true, chatThemes: [], activeChatTheme: null, updatedAt: 0 };
}

export function saveServerUiPreferences(
  patch: Partial<Pick<PocketUiPreferences, "hiddenProfiles" | "vaultPinHash" | "quickPrompts" | "approvalRules" | "hidePushPreview" | "pagesMonthlyCleanup" | "chatThemes" | "activeChatTheme">>
): PocketUiPreferences {
  const current = loadServerUiPreferences();
  const next: PocketUiPreferences = {
    hiddenProfiles:
      patch.hiddenProfiles !== undefined
        ? normalizeHiddenProfiles(patch.hiddenProfiles)
        : current.hiddenProfiles,
    approvalRules:
      patch.approvalRules !== undefined ? normalizeApprovalRules(patch.approvalRules) : current.approvalRules,
    vaultPinHash:
      patch.vaultPinHash !== undefined
        ? normalizePinHash(patch.vaultPinHash)
        : current.vaultPinHash,
    quickPrompts:
      patch.quickPrompts !== undefined
        ? normalizeQuickPrompts(patch.quickPrompts)
        : current.quickPrompts,
    hidePushPreview: patch.hidePushPreview !== undefined ? patch.hidePushPreview === true : current.hidePushPreview,
    pagesMonthlyCleanup:
      patch.pagesMonthlyCleanup !== undefined ? patch.pagesMonthlyCleanup !== false : current.pagesMonthlyCleanup,
    chatThemes: patch.chatThemes !== undefined ? normalizeChatThemes(patch.chatThemes) : current.chatThemes,
    activeChatTheme: patch.activeChatTheme !== undefined ? normalizeThemeId(patch.activeChatTheme) : current.activeChatTheme,
    // Also the version of this file: two saves in the same millisecond must not look alike.
    updatedAt: Math.max(Date.now(), current.updatedAt + 1),
  };

  const dir = getPushDataDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const filePath = getPrefsPath();
  const tmpPath = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(4).toString("hex")}`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
  } finally {
    if (fs.existsSync(tmpPath)) fs.rmSync(tmpPath, { force: true });
  }
  return next;
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 32 * 1024) throw new Error("BODY_TOO_LARGE");
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("INVALID_JSON");
  }
  return parsed as Record<string, unknown>;
}

export async function handlePocketPreferencesRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  pathname: string
): Promise<boolean> {
  if (pathname !== "/api/pocket/preferences") {
    return false;
  }

  const method = (req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "PUT") {
    sendJson(res, 405, { error: "method_not_allowed" });
    return true;
  }

  if (method === "PUT" && !isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "forbidden_origin" });
    return true;
  }

  const authenticated = await verifyHermesSession(req, config);
  if (!authenticated) {
    sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }

  if (method === "GET") {
    const prefs = loadServerUiPreferences();
    sendJson(res, 200, { ok: true, ...prefs });
    return true;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: "bad_request" });
    return true;
  }

  const patch: Partial<
    Pick<PocketUiPreferences, "hiddenProfiles" | "vaultPinHash" | "quickPrompts" | "approvalRules" | "hidePushPreview" | "pagesMonthlyCleanup" | "chatThemes" | "activeChatTheme">
  > = {};
  if ("approvalRules" in body) {
    patch.approvalRules = normalizeApprovalRules(body.approvalRules);
  }
  if ("hiddenProfiles" in body) {
    patch.hiddenProfiles = normalizeHiddenProfiles(body.hiddenProfiles);
  }
  if ("vaultPinHash" in body) {
    if (body.vaultPinHash !== null && body.vaultPinHash !== "" && !normalizePinHash(body.vaultPinHash)) {
      sendJson(res, 400, { error: "invalid_pin_hash" });
      return true;
    }
    patch.vaultPinHash = normalizePinHash(body.vaultPinHash);
  }
  if ("quickPrompts" in body) {
    patch.quickPrompts = normalizeQuickPrompts(body.quickPrompts);
  }
  if ("hidePushPreview" in body) {
    patch.hidePushPreview = body.hidePushPreview === true;
  }
  if ("activeChatTheme" in body) {
    patch.activeChatTheme = normalizeThemeId(body.activeChatTheme);
  }
  if ("chatThemes" in body) {
    patch.chatThemes = normalizeChatThemes(body.chatThemes);
  }
  if ("pagesMonthlyCleanup" in body) {
    patch.pagesMonthlyCleanup = body.pagesMonthlyCleanup !== false;
  }

  // A list is always saved as a whole. Whoever built it on an older state (`basedOn`) gets told, loads again and
  // repeats the change, so two devices saving at the same moment both get their entry in.
  if (typeof body.basedOn === "number" && body.basedOn !== loadServerUiPreferences().updatedAt) {
    sendJson(res, 409, { error: "preferences_changed", detail: "Gerade wurde auf einem anderen Gerät gespeichert. Bitte noch einmal versuchen." });
    return true;
  }

  const updated = saveServerUiPreferences(patch);
  sendJson(res, 200, { ok: true, ...updated });
  return true;
}
