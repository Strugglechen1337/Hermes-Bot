import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import * as webpushNs from "web-push";
import type { ServerConfig } from "./config.js";
import { isPushPreviewHidden, maskPushBody } from "./pushPrivacy.js";
import { isSameOriginRequest } from "./security.js";
import { withBotEmoji } from "./botEmoji.js";

const webpush =
  (webpushNs as unknown as { default?: typeof webpushNs }).default ?? webpushNs;

export interface StoredPushSubscription {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  createdAt: number;
  userAgent?: string;
}

export interface PushPreferences {
  globalEnabled: boolean;
  disabledBots: string[];
}

interface PushStoreFile {
  vapidPublicKey: string;
  vapidPrivateKey: string;
  botPushToken: string;
  subscriptions: StoredPushSubscription[];
  preferences: PushPreferences;
  privateBots: string[];
}

export function getPushDataDir(): string {
  const configured = process.env.PUSH_DATA_DIR?.trim();
  if (configured) return path.resolve(configured);
  return path.resolve(process.cwd(), ".data");
}

function getStorePath(): string {
  return path.join(getPushDataDir(), "push-store.json");
}

function getTokenPath(): string {
  return path.join(getPushDataDir(), "bot-push-token");
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage, maxBytes = 32 * 1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) throw new Error("BODY_TOO_LARGE");
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  const raw = Buffer.concat(chunks).toString("utf8");
  const parsed = JSON.parse(raw);
  return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
}

let cachedStore: PushStoreFile | null = null;
let cachedStorePath: string | null = null;

// Tracks foreground client presence per form-factor (mobile vs desktop) so an open
// desktop browser tab never suppresses Web Push notifications to a locked iPhone,
// while still suppressing redundant banners on the active device itself.
let mobilePresenceVisible = false;
let mobilePresenceUpdatedAt = 0;
let desktopPresenceVisible = false;
let desktopPresenceUpdatedAt = 0;
const CLIENT_PRESENCE_TTL_MS = 25_000;
const SAFE_LOG_BOT_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const recentBotPushAt = new Map<string, number>();

export function isOrdinaryPushTag(tag: string): boolean {
  return /^(hermes-bot-|hermes-group-|hermes-feed-refresh$)/.test(tag);
}

export function updateClientPushPresence(
  visible: boolean,
  nowMs = Date.now(),
  isMobile = true
): void {
  if (isMobile) {
    mobilePresenceVisible = visible;
    mobilePresenceUpdatedAt = nowMs;
  } else {
    desktopPresenceVisible = visible;
    desktopPresenceUpdatedAt = nowMs;
  }
}

export function isClientCurrentlyForeground(nowMs = Date.now()): boolean {
  return mobilePresenceVisible && nowMs - mobilePresenceUpdatedAt < CLIENT_PRESENCE_TTL_MS;
}

function isDesktopCurrentlyForeground(nowMs = Date.now()): boolean {
  return desktopPresenceVisible && nowMs - desktopPresenceUpdatedAt < CLIENT_PRESENCE_TTL_MS;
}

export function recordBotPushSent(bot: string, nowMs = Date.now()): void {
  const clean = bot.trim();
  if (!clean) return;
  recentBotPushAt.set(clean, nowMs);
}

export function wasBotPushedRecently(
  bot: string,
  windowMs = 20_000,
  nowMs = Date.now()
): boolean {
  const clean = bot.trim();
  if (!clean) return false;
  const last = recentBotPushAt.get(clean);
  return typeof last === "number" && nowMs - last < windowMs;
}

export function hasActivePushSubscriptions(): boolean {
  const store = ensureStore();
  return store.subscriptions.length > 0 && store.preferences.globalEnabled;
}

function normalizeBotList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .filter((x): x is string => typeof x === "string")
        .map((x) => x.trim())
        .filter((x) => /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(x))
    )
  );
}

function normalizePreferences(raw: unknown): PushPreferences {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    globalEnabled: typeof obj.globalEnabled === "boolean" ? obj.globalEnabled : true,
    disabledBots: normalizeBotList(obj.disabledBots),
  };
}

function ensureStore(): PushStoreFile {
  const storePath = getStorePath();
  if (cachedStore && cachedStorePath === storePath) {
    return cachedStore;
  }

  const dir = getPushDataDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

  if (fs.existsSync(storePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(storePath, "utf8")) as Partial<PushStoreFile>;
      if (parsed.vapidPublicKey && parsed.vapidPrivateKey && parsed.botPushToken) {
        const loaded: PushStoreFile = {
          vapidPublicKey: parsed.vapidPublicKey,
          vapidPrivateKey: parsed.vapidPrivateKey,
          botPushToken: parsed.botPushToken,
          subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
          preferences: normalizePreferences(parsed.preferences),
          privateBots: normalizeBotList(parsed.privateBots),
        };
        persistBotToken(loaded.botPushToken);
        cachedStore = loaded;
        cachedStorePath = storePath;
        return loaded;
      }
    } catch {
      // Preserve corrupted file for diagnosis before regenerating
      try {
        fs.copyFileSync(storePath, `${storePath}.corrupt-${Date.now()}`);
      } catch {
        // ignore backup error
      }
    }
  }

  const keys = webpush.generateVAPIDKeys();
  const fresh: PushStoreFile = {
    vapidPublicKey: keys.publicKey,
    vapidPrivateKey: keys.privateKey,
    botPushToken: crypto.randomBytes(32).toString("hex"),
    subscriptions: [],
    preferences: { globalEnabled: true, disabledBots: [] },
    privateBots: [],
  };
  saveStore(fresh);
  return fresh;
}

/**
 * Syncs private-bot isolation state into the push store so private bots can
 * never send Web Push notifications (even if invoked directly via `send-push`).
 */
export function setBotPrivateInPushStore(profileName: string, isPrivate: boolean): void {
  const clean = profileName.trim();
  if (!clean || clean === "default") return;
  const store = ensureStore();
  const next = isPrivate
    ? Array.from(new Set([...store.privateBots, clean]))
    : store.privateBots.filter((b) => b !== clean);
  store.privateBots = next;
  saveStore(store);
}

function hasPrivateFlagInProfileYaml(profText: string): boolean {
  const lines = profText.split(/\r?\n/);
  let pocketIndent: number | null = null;
  for (const line of lines) {
    if (/^\s*(?:#.*)?$/.test(line)) continue;
    const indent = line.match(/^(\s*)/)?.[1].length ?? 0;
    if (pocketIndent !== null) {
      if (indent <= pocketIndent) {
        pocketIndent = null;
      } else if (/^\s*private\s*:\s*true\b/i.test(line)) {
        return true;
      }
    }
    if (pocketIndent === null && /^\s*hermes-pocket\s*:/i.test(line)) {
      pocketIndent = indent;
    }
  }
  return false;
}

const privateFlagCache = new Map<string, { cfgMtime: number; profMtime: number; value: boolean }>();

function safeMtimeMs(filePath: string): number {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return -1;
  }
}

/**
 * Checks whether a profile is isolated in the Private Bot Vault either via the
 * push store mirror or directly on disk in Hermes profile config/metadata.
 */
export function isBotPrivateOnServer(botName: string, store?: PushStoreFile): boolean {
  const clean = botName.trim();
  if (!clean || clean === "default") return false;
  const currentStore = store ?? ensureStore();
  if (currentStore.privateBots.includes(clean)) return true;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(clean)) return false;

  try {
    const hermesHome = process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
    const profileDir = path.join(hermesHome, "profiles", clean);
    const configPath = path.join(profileDir, "config.yaml");
    const profileYamlPath = path.join(profileDir, "profile.yaml");
    const cfgMtime = safeMtimeMs(configPath);
    const profMtime = safeMtimeMs(profileYamlPath);
    const cacheKey = `${hermesHome}\0${clean}`;
    const cached = privateFlagCache.get(cacheKey);
    if (cached && cached.cfgMtime === cfgMtime && cached.profMtime === profMtime) {
      return cached.value;
    }

    let isPrivate = false;
    if (cfgMtime >= 0) {
      const cfgText = fs.readFileSync(configPath, "utf8");
      if (/^\s*bot_mode_protocol\s*:\s*false\b/m.test(cfgText)) {
        isPrivate = true;
      }
    }
    if (!isPrivate && profMtime >= 0) {
      const profText = fs.readFileSync(profileYamlPath, "utf8");
      if (hasPrivateFlagInProfileYaml(profText)) {
        isPrivate = true;
      }
    }
    if (privateFlagCache.size > 200) privateFlagCache.clear();
    privateFlagCache.set(cacheKey, { cfgMtime, profMtime, value: isPrivate });
    return isPrivate;
  } catch {
    // Non-fatal
  }
  return false;
}

export function getPushBlockReason(
  botName: string,
  store?: PushStoreFile
): "private_bot" | "global_disabled" | "bot_disabled" | null {
  const currentStore = store ?? ensureStore();
  const clean = botName.trim();
  if (clean && isBotPrivateOnServer(clean, currentStore)) {
    return "private_bot";
  }
  if (!currentStore.preferences.globalEnabled) {
    return "global_disabled";
  }
  if (clean && currentStore.preferences.disabledBots.includes(clean)) {
    return "bot_disabled";
  }
  return null;
}

function persistBotToken(token: string): void {
  try {
    const tokenPath = getTokenPath();
    fs.writeFileSync(tokenPath, `${token}\n`, { mode: 0o600 });
  } catch {
    // Non-fatal on Windows/restricted FS
  }
}

function saveStore(store: PushStoreFile): void {
  const dir = getPushDataDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const storePath = getStorePath();
  const tmpPath = `${storePath}.tmp.${process.pid}.${crypto.randomBytes(4).toString("hex")}`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), { mode: 0o600 });
  fs.renameSync(tmpPath, storePath);
  persistBotToken(store.botPushToken);
  cachedStore = store;
  cachedStorePath = storePath;
}

function configureVapid(store: PushStoreFile): void {
  // Apple Web Push (web.push.apple.com) rejects `.localhost` / bare hostnames in VAPID `sub`.
  const subject =
    process.env.VAPID_SUBJECT?.trim() || "mailto:notifications@hermes-pocket.app";
  webpush.setVapidDetails(subject, store.vapidPublicKey, store.vapidPrivateKey);
}

export async function verifyHermesSession(req: IncomingMessage, config: ServerConfig): Promise<boolean> {
  const cookie = req.headers.cookie;
  if (!cookie) return false;
  try {
    const res = await fetch(`${config.hermesBaseUrl}/api/auth/me`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Cookie: String(cookie),
        "User-Agent": "hermes-pocket-bff/0.1",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function hasValidBotPushToken(req: IncomingMessage, store: PushStoreFile): boolean {
  const header = req.headers["x-pocket-push-token"];
  const candidate = typeof header === "string" ? header.trim() : "";
  if (!candidate || candidate.length !== store.botPushToken.length) return false;
  try {
    return crypto.timingSafeEqual(
      Buffer.from(candidate, "utf8"),
      Buffer.from(store.botPushToken, "utf8")
    );
  } catch {
    return false;
  }
}

/** True when the request carries the local bot token (the helper scripts in `bin/` on this server). */
export function isBotPushTokenRequest(req: IncomingMessage): boolean {
  return hasValidBotPushToken(req, ensureStore());
}

/** `<hermes home>/profiles/<bot>/assets/avatar.*` (the main bot "default" keeps it in `<hermes home>/assets`). */
export function findBotAvatarFile(bot: string, hermesHome = process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes")): string | null {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(bot)) return null;
  const dir = bot === "default" ? path.join(hermesHome, "assets") : path.join(hermesHome, "profiles", bot, "assets");
  for (const ext of [".jpg", ".jpeg", ".png", ".webp"]) {
    const file = path.join(dir, `avatar${ext}`);
    try {
      if (fs.statSync(file).isFile()) return file;
    } catch {
      // try the next
    }
  }
  return null;
}

/** The request never left this machine (no network, no DNS), so sending it again cannot show it twice. */
const OFFLINE_CODES = new Set(["EAI_AGAIN", "ENOTFOUND", "ENETUNREACH", "ENETDOWN", "EHOSTUNREACH", "ECONNREFUSED"]);
const OFFLINE_RETRY_MS = [20_000, 120_000];

function retryPushWhenOnline(send: () => Promise<unknown>, attempt = 0): void {
  const wait = OFFLINE_RETRY_MS[attempt];
  if (wait === undefined) return;
  setTimeout(() => {
    send().then(
      () => console.log("[hermes-pocket] Web Push sent after a network problem."),
      (err: unknown) => {
        if (isOfflineError(err)) retryPushWhenOnline(send, attempt + 1);
      }
    );
  }, wait).unref();
}

function isOfflineError(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && OFFLINE_CODES.has(String((err as { code?: unknown }).code)));
}

export async function dispatchPushNotification(payload: {
  title: string;
  body: string;
  bot?: string;
  tag?: string;
  url?: string;
}): Promise<{ sent: number; failed: number; total: number; lastError?: string }> {
  const store = ensureStore();
  if (store.subscriptions.length === 0) {
    return { sent: 0, failed: 0, total: 0 };
  }

  configureVapid(store);
  const bot = (payload.bot || "").trim();
  const effectiveTag = payload.tag || (payload.bot ? `hermes-bot-${payload.bot}` : "hermes-pocket");
  const jsonPayload = JSON.stringify({
    title: (bot ? withBotEmoji(payload.title, bot) : payload.title).slice(0, 120),
    // The service worker loads this with the user's session and shows it where the platform allows
    // (Android, desktop); iOS always shows the app icon.
    ...(bot && !isBotPrivateOnServer(bot, store) ? { icon: `/api/pocket/push/avatar/${encodeURIComponent(bot)}` } : {}),
    body: maskPushBody(payload, isPushPreviewHidden()).slice(0, 320),
    bot: payload.bot || "",
    tag: effectiveTag,
    url: payload.url || (payload.bot ? `/?bot=${encodeURIComponent(payload.bot)}` : "/"),
  });

  let sent = 0;
  let failed = 0;
  let lastError: string | undefined;
  const expiredEndpoints = new Set<string>();

  // Only suppress ordinary chat/group/feed banners on Desktop while a Desktop tab is visible;
  // test pushes, approvals, 2FA codes, and operational warnings always deliver to every device.
  const skipDesktopWns = isOrdinaryPushTag(effectiveTag) && isDesktopCurrentlyForeground();
  const targetSubs = skipDesktopWns
    ? store.subscriptions.filter((sub) => {
        const ua = sub.userAgent || "";
        const isDesktopSub =
          /notify\.windows\.com/i.test(sub.endpoint) ||
          (ua && !/iPhone|iPad|iPod|Android|Mobile/i.test(ua));
        return !isDesktopSub;
      })
    : store.subscriptions;

  await Promise.all(
    targetSubs.map(async (sub) => {
      const send = () =>
        webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            expirationTime: sub.expirationTime ?? null,
            keys: sub.keys,
          },
          jsonPayload,
          { TTL: 86_400, urgency: "high" }
        );
      try {
        await send();
        sent += 1;
      } catch (err) {
        failed += 1;
        const statusCode =
          err && typeof err === "object" && "statusCode" in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        const body =
          err && typeof err === "object" && "body" in err
            ? String((err as { body?: unknown }).body || "")
            : "";
        const msg = err instanceof Error ? err.message : String(err);
        lastError = statusCode ? `HTTP ${statusCode} ${body || msg}`.trim() : msg;
        console.error("[hermes-pocket] Web Push send failed:", lastError);
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.add(sub.endpoint);
        }
        if (isOfflineError(err)) retryPushWhenOnline(send);
      }
    })
  );

  if (expiredEndpoints.size > 0) {
    store.subscriptions = store.subscriptions.filter((s) => !expiredEndpoints.has(s.endpoint));
    saveStore(store);
  }

  return { sent, failed, total: store.subscriptions.length, ...(lastError ? { lastError } : {}) };
}

export async function handlePocketPushRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  pathname: string
): Promise<boolean> {
  if (!pathname.startsWith("/api/pocket/push/")) {
    return false;
  }

  const method = (req.method || "GET").toUpperCase();
  const store = ensureStore();

  // /api/pocket/push/notify accepts EITHER local bot token OR authenticated Same-Origin user session
  if (pathname === "/api/pocket/push/notify") {
    if (method !== "POST") {
      sendJson(res, 405, { error: "method_not_allowed" });
      return true;
    }

    const tokenAuth = hasValidBotPushToken(req, store);
    if (!tokenAuth) {
      if (!isSameOriginRequest(req)) {
        sendJson(res, 403, { error: "forbidden_origin" });
        return true;
      }
      const userOk = await verifyHermesSession(req, config);
      if (!userOk) {
        sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung erforderlich." });
        return true;
      }
    }

    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { error: "bad_request", detail: "Ungültiger JSON-Body." });
      return true;
    }

    const title = typeof body.title === "string" && body.title.trim() ? body.title.trim() : "Hermes Bots";
    const text = typeof body.body === "string" && body.body.trim() ? body.body.trim() : "";
    const bot = typeof body.bot === "string" ? body.bot.trim() : "";
    const tag = typeof body.tag === "string" ? body.tag.trim() : undefined;

    if (!text) {
      sendJson(res, 400, { error: "invalid_body", detail: "Nachrichtentext fehlt." });
      return true;
    }

    const blocked = getPushBlockReason(bot, store);
    if (blocked) {
      sendJson(res, 200, { ok: true, sent: 0, failed: 0, total: store.subscriptions.length, blocked });
      return true;
    }

    // Prevent duplicate banners when both a backgrounded browser tab (`notifyIfBackgrounded`)
    // and the server-side SQLite `pushWatcher` (or multiple backgrounded tabs) report the
    // same ordinary bot reply within 20s. Custom tags (`approval-*`, `secret-*`, `clarify-*`)
    // and local bot-token alerts always pass through.
    const isMobileReq = /iPhone|iPad|iPod|Android|Mobile/i.test(String(req.headers["user-agent"] || ""));
    if (!tokenAuth && isMobileReq) {
      // `notifyIfBackgrounded` only fires when `document.visibilityState !== "visible"`,
      // so clear stale mobile foreground presence if the lock-screen beacon lagged or dropped.
      updateClientPushPresence(false, Date.now(), true);
    }
    const isOrdinaryChatNotify = !tokenAuth && Boolean(bot) && (!tag || tag === `hermes-bot-${bot}`);
    if (isOrdinaryChatNotify && (wasBotPushedRecently(bot, 20_000) || isClientCurrentlyForeground())) {
      sendJson(res, 200, {
        ok: true,
        sent: 0,
        failed: 0,
        total: store.subscriptions.length,
        deduplicated: true,
      });
      return true;
    }

    const stats = await dispatchPushNotification({ title, body: text, bot, tag });
    if (bot && stats.sent > 0 && (!tag || tag === `hermes-bot-${bot}`)) {
      recordBotPushSent(bot);
    }
    console.log(`[hermes-pocket] Push notify for ${bot && SAFE_LOG_BOT_RE.test(bot) ? bot : "app"} (sent=${stats.sent}, failed=${stats.failed})`);
    sendJson(res, 200, { ok: true, ...stats });
    return true;
  }

  // All browser-facing push management routes require Same-Origin + valid Hermes auth cookie
  if (!isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "forbidden_origin", detail: "Cross-Origin-Anfrage abgelehnt." });
    return true;
  }

  const authenticated = await verifyHermesSession(req, config);
  if (!authenticated) {
    sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }

  // Bot picture for the notification icon (loaded by the service worker with the user's session).
  if (pathname.startsWith("/api/pocket/push/avatar/") && method === "GET") {
    let bot = "";
    try {
      bot = decodeURIComponent(pathname.slice("/api/pocket/push/avatar/".length)).trim();
    } catch {
      sendJson(res, 400, { error: "bad_request" });
      return true;
    }
    const file = bot && !isBotPrivateOnServer(bot, store) ? findBotAvatarFile(bot) : null;
    if (!file) {
      sendJson(res, 404, { error: "not_found" });
      return true;
    }
    const ext = path.extname(file).toLowerCase();
    const type = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "private, max-age=3600" });
    const stream = fs.createReadStream(file);
    res.on("close", () => {
      if (!stream.destroyed) stream.destroy();
    });
    stream.on("error", () => {
      if (!res.writableEnded) res.destroy();
    });
    stream.pipe(res);
    return true;
  }

  if (pathname === "/api/pocket/push/presence" && method === "POST") {
    let body: Record<string, unknown> = {};
    try {
      body = await readJsonBody(req);
    } catch {
      // ignore malformed beacon body
    }
    const visible = Boolean(body.visible);
    const isMobile = /iPhone|iPad|iPod|Android|Mobile/i.test(String(req.headers["user-agent"] || ""));
    updateClientPushPresence(visible, Date.now(), isMobile);
    sendJson(res, 200, { ok: true, visible });
    return true;
  }

  if (pathname === "/api/pocket/push/status" && method === "GET") {
    sendJson(res, 200, {
      ok: true,
      supported: true,
      vapidPublicKey: store.vapidPublicKey,
      subscribedCount: store.subscriptions.length,
      preferences: store.preferences,
    });
    return true;
  }

  if (pathname === "/api/pocket/push/preferences") {
    if (method === "GET") {
      sendJson(res, 200, { ok: true, preferences: store.preferences });
      return true;
    }
    if (method !== "PUT") {
      sendJson(res, 405, { error: "method_not_allowed" });
      return true;
    }
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { error: "bad_request" });
      return true;
    }

    const next: PushPreferences = {
      globalEnabled:
        typeof body.globalEnabled === "boolean"
          ? body.globalEnabled
          : store.preferences.globalEnabled,
      disabledBots: Array.isArray(body.disabledBots)
        ? normalizeBotList(body.disabledBots)
        : [...store.preferences.disabledBots],
    };

    if (typeof body.bot === "string" && typeof body.enabled === "boolean") {
      const target = body.bot.trim();
      if (/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(target)) {
        if (body.enabled) {
          next.disabledBots = next.disabledBots.filter((b) => b !== target);
        } else if (!next.disabledBots.includes(target)) {
          next.disabledBots.push(target);
        }
      }
    }

    store.preferences = next;
    saveStore(store);
    sendJson(res, 200, { ok: true, preferences: store.preferences });
    return true;
  }

  if (pathname === "/api/pocket/push/subscribe" && method === "POST") {
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { error: "bad_request" });
      return true;
    }

    const sub = (body.subscription && typeof body.subscription === "object"
      ? body.subscription
      : body) as Record<string, unknown>;
    const endpoint = typeof sub.endpoint === "string" ? sub.endpoint.trim() : "";
    const keys =
      sub.keys && typeof sub.keys === "object" ? (sub.keys as Record<string, unknown>) : null;
    const p256dh = typeof keys?.p256dh === "string" ? keys.p256dh.trim() : "";
    const auth = typeof keys?.auth === "string" ? keys.auth.trim() : "";

    if (!endpoint.startsWith("https://") || !p256dh || !auth) {
      sendJson(res, 400, { error: "invalid_subscription", detail: "Ungültige Push-Subscription." });
      return true;
    }

    const existingIdx = store.subscriptions.findIndex((s) => s.endpoint === endpoint);
    const entry: StoredPushSubscription = {
      endpoint,
      expirationTime: typeof sub.expirationTime === "number" ? sub.expirationTime : null,
      keys: { p256dh, auth },
      createdAt: Date.now(),
      userAgent: String(req.headers["user-agent"] || "").slice(0, 120),
    };
    if (existingIdx >= 0) {
      store.subscriptions[existingIdx] = entry;
    } else {
      store.subscriptions.push(entry);
      if (store.subscriptions.length > 10) {
        store.subscriptions = store.subscriptions.slice(-10);
      }
    }
    saveStore(store);
    sendJson(res, 200, { ok: true, subscribedCount: store.subscriptions.length });
    return true;
  }

  if (pathname === "/api/pocket/push/unsubscribe" && method === "POST") {
    let body: Record<string, unknown> = {};
    try {
      body = await readJsonBody(req);
    } catch {
      // ignore
    }
    const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
    if (endpoint) {
      store.subscriptions = store.subscriptions.filter((s) => s.endpoint !== endpoint);
    } else {
      store.subscriptions = [];
    }
    saveStore(store);
    sendJson(res, 200, { ok: true, subscribedCount: store.subscriptions.length });
    return true;
  }

  if (pathname === "/api/pocket/push/test" && method === "POST") {
    const stats = await dispatchPushNotification({
      title: "Hermes Bots",
      body: "Push-Benachrichtigungen funktionieren! Deine Bots können dich jetzt direkt erreichen.",
      tag: "hermes-pocket-test",
    });
    sendJson(res, 200, { ok: true, ...stats });
    return true;
  }

  sendJson(res, 404, { error: "not_found" });
  return true;
}
