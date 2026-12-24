import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import type { ServerConfig } from "./config.js";
import { isFeedItemOver } from "./feedExpiry.js";
import {
  dispatchPushNotification,
  getPushDataDir,
  hasActivePushSubscriptions,
  isBotPrivateOnServer,
  isClientCurrentlyForeground,
  verifyHermesSession,
} from "./push.js";
import { isSameOriginRequest } from "./security.js";

export type FeedCategory =
  | "weekend"
  | "local"
  | "calendar"
  | "mail"
  | "idea"
  | "deal"
  | "alert";

export interface FeedHighlightBox {
  badge?: string;
  title: string;
  subtitle?: string;
  tone?: "info" | "warn" | "accent";
}

export interface FeedItem {
  id: string;
  title: string;
  body: string;
  category: FeedCategory;
  bot: string;
  imageUrl?: string;
  highlight?: FeedHighlightBox;
  actionLabel?: string;
  actionPrompt?: string;
  discussPrompt?: string;
  sourceUrl?: string;
  liked?: boolean;
  /** When it became a favourite; cards from before 4.73.0 have none. */
  likedAt?: number;
  dismissed?: boolean;
  /** Swiped past with "Drin lassen": stays readable until it expires, says nothing about taste. */
  kept?: boolean;
  createdAt: number;
}

export interface FeedStoreFile {
  items: FeedItem[];
  preferences: string[];
  lastVisitedAt: number;
}

const VALID_CATEGORIES = new Set<FeedCategory>([
  "weekend",
  "local",
  "calendar",
  "mail",
  "idea",
  "deal",
  "alert",
]);
const SAFE_BOT_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const MAX_FEED_ITEMS = 60;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const DEDUP_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_PREFERENCES = 20;
const LESS_RE = /^weniger:\s*/i;
/**
 * Appointments, mail and warnings are news, not taste: swiping one away only means "done",
 * and new ones always get through. Missing one would hurt more than seeing it.
 */
const ALWAYS_WANTED = new Set<FeedCategory>(["alert", "calendar", "mail"]);

function setLiked(item: FeedItem, liked: boolean, nowMs = Date.now()): void {
  if (!liked) delete item.likedAt;
  else if (!item.liked) item.likedAt = nowMs;
  item.liked = liked;
}

/** Favourites that say something about taste. Liking a parcel notice does not ask for more parcels. */
export function likedTopics(items: FeedItem[]): string[] {
  return items.filter((it) => it.liked && !ALWAYS_WANTED.has(it.category)).map((it) => it.title);
}

/** Wishes and unwanted topics are capped separately, so many swipes to the left never push out a wish. */
export function capPreferences(preferences: string[]): string[] {
  let wishes = 0;
  let unwanted = 0;
  return preferences.filter((p) => (LESS_RE.test(p) ? ++unwanted : ++wishes) <= MAX_PREFERENCES);
}

const SKIP_REASONS: Record<string, string | undefined> = {
  unwanted_topic: "Dieses Thema möchte der Nutzer nicht mehr sehen. Bitte ein anderes wählen.",
  repeated_topic: "Dieses Thema gab es in den letzten 7 Tagen schon. Bitte ein anderes wählen, nicht nur den Titel ändern.",
};

export type FeedVerdict = "like" | "less" | "keep" | "none" | "remove";
const VERDICTS = new Set<FeedVerdict>(["like", "less", "keep", "none", "remove"]);

function lessPreference(title: string): string {
  return `Weniger: ${title.replace(/\s+/g, " ").trim()}`.slice(0, 140);
}

/**
 * Every verdict sets the card's whole state, so the same call also undoes an earlier one.
 * like = favourite (until its date has passed, see feedExpiry.ts), less = away and avoid the topic, keep = leave it in, none = undecided again,
 * remove = away without any conclusion.
 */
export function applyFeedVerdict(store: FeedStoreFile, id: string, verdict: FeedVerdict): FeedItem | null {
  const item = store.items.find((it) => it.id === id);
  if (!item) return null;
  setLiked(item, verdict === "like");
  item.kept = verdict === "keep";
  item.dismissed = verdict === "less" || verdict === "remove";
  const less = lessPreference(item.title);
  const others = store.preferences.filter((p) => p !== less);
  store.preferences = capPreferences(verdict === "less" && !ALWAYS_WANTED.has(item.category) ? [less, ...others] : others);
  return item;
}

/** Words that say when or how new something is, not what it is about. */
const FILLER_WORDS = new Set(
  "montag dienstag mittwoch donnerstag freitag samstag sonntag wochenende heute morgen abend woche neue neuer neues neuen diese dieser dieses nicht".split(" ")
);
const topicWords = (title: string) =>
  new Set(normalizeTitleKey(title).split(" ").filter((w) => w.length > 3 && !FILLER_WORDS.has(w)));

/** True when two titles are nearly the same: at least two words in common and most of the shorter one. */
export function isSameTopic(a: string, b: string): boolean {
  if (normalizeTitleKey(a) === normalizeTitleKey(b)) return true;
  const words = topicWords(a);
  const other = topicWords(b);
  const shared = [...other].filter((w) => words.has(w)).length;
  return shared >= 2 && shared / Math.min(words.size, other.size) >= 0.75;
}

/** True when the title is nearly the same as a topic that was swiped away for good. */
export function isUnwantedTitle(title: string, preferences: string[]): boolean {
  return preferences.some((p) => LESS_RE.test(p) && isSameTopic(title, p.replace(LESS_RE, "")));
}

let feedRefreshRunning = false;
let feedRefreshStartedAt = 0;
let feedLastRefreshAt = 0;
let feedLastRefreshAdded = 0;
let feedLastRefreshError: string | null = null;

function resolveHermesBinary(): string {
  const candidates = [
    process.env.HERMES_BIN?.trim(),
    path.join(os.homedir(), ".local", "bin", "hermes"),
    "/usr/local/bin/hermes",
    "hermes",
  ].filter((x): x is string => Boolean(x));
  for (const bin of candidates) {
    if (bin === "hermes" || fs.existsSync(bin)) return bin;
  }
  return "hermes";
}

function triggerSilentFeedRefresh(dataDir = getPushDataDir()): boolean {
  const now = Date.now();
  if (feedRefreshRunning && now - feedRefreshStartedAt < 180_000) {
    return false;
  }
  feedRefreshRunning = true;
  feedRefreshStartedAt = now;

  const hermesHome = process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
  const novaDir = path.join(hermesHome, "profiles", "nova-chief");
  const hasNova = fs.existsSync(novaDir);
  const store = loadFeedStore(dataDir);
  const morePrefs = store.preferences.filter((p) => !LESS_RE.test(p));
  const lessPrefs = store.preferences
    .filter((p) => LESS_RE.test(p))
    .map((p) => p.replace(LESS_RE, "").trim())
    .filter(Boolean);
  const likedTitles = likedTopics(store.items).slice(0, 8).map((title) => `„${title}“`);
  const wishNote =
    (morePrefs.length > 0
      ? ` Berücksichtige besonders diese Nutzer-Wünsche: ${morePrefs.join(", ")}.`
      : "") +
    (likedTitles.length > 0
      ? ` Das kam gut an, gern mehr in dieser Art, aber nicht dasselbe noch einmal: ${likedTitles.join(", ")}.`
      : "") +
    (lessPrefs.length > 0
      ? ` Diese Themen will der Nutzer nicht mehr sehen, auch nicht unter anderem Titel: ${lessPrefs.join(", ")}.`
      : "");
  const feedJsonPath = feedFilePath(dataDir);
  const publishFeedBin = path.resolve(process.cwd(), "bin", "publish-feed");
  const prompt =
    "Kuratiere sparsam 3 bis 5 wirklich nützliche, abwechslungsreiche Karten für den persönlichen Feed " +
    `(komplett still im Hintergrund, kein Push). Lies kurz \`${feedJsonPath}\` ` +
    "(Wünsche, Favoriten, bereits vorhandene Karten – KEINE thematischen oder örtlichen Duplikate unter anderem Titel!). " +
    "Favorisierte Hinweise, Termine und Mails sind nur gemerkt, kein Wunsch nach mehr davon. " +
    "Veröffentliche NIEMALS triviale 'nichts los'-Meldungen (z. B. dass am Wochenende/Samstag/Sonntag keine Arbeitstermine anstehen). " +
    "Hat eine Karte einen Termin oder eine Frist, nenne den letzten Tag als Datum im `--badge` " +
    "(z. B. „SO · 27. DEZ“ oder „BIS 4. JAN“): Danach verschwindet sie von selbst. " +
    "Nutze vorhandene Bot-Stände (News, Kalender für echte Termine/Überschneidungen, Übergaben) sowie aktuelle " +
    "Wochenend-/Lokal-Tipps für die Umgebung und proaktive Vorschläge mit konkretem `--action` & `--prompt`, " +
    `und veröffentliche jede Karte einzeln mit \`${publishFeedBin}\`.` +
    wishNote +
    " Antworte am Ende nur mit [SILENT].";

  const env: NodeJS.ProcessEnv = { ...process.env };
  if (hasNova) {
    env.HERMES_PROFILE = "nova-chief";
    env.HERMES_HOME = novaDir;
  } else {
    env.HERMES_HOME = hermesHome;
  }

  const bin = resolveHermesBinary();
  const beforeIds = new Set(store.items.map((it) => it.id));
  feedLastRefreshError = null;
  execFile(
    bin,
    ["chat", "--model", "gpt-6-luna", "-q", prompt, "-Q", "--source", "oneshot"],
    { timeout: 150_000, maxBuffer: 1024 * 1024, env },
    (err) => {
      feedRefreshRunning = false;
      feedLastRefreshAt = Date.now();
      const afterStore = loadFeedStore(dataDir);
      const added = afterStore.items.filter((it) => !it.dismissed && !beforeIds.has(it.id)).length;
      feedLastRefreshAdded = added;
      if (err) {
        feedLastRefreshError = err.message.slice(0, 120);
        console.warn("[hermes-pocket] silent feed refresh finished with error:", err.message.slice(0, 160));
      } else {
        console.log(`[hermes-pocket] silent feed refresh ok (added=${added})`);
        if (added > 0 && hasActivePushSubscriptions() && !isClientCurrentlyForeground()) {
          void dispatchPushNotification({
            title: "✨ Feed aktualisiert",
            body: `${added} neue ${added === 1 ? "Karte" : "Karten"} in deinem Feed bereit.`,
            tag: "hermes-feed-refresh",
            url: "/?tab=feed",
          }).catch(() => undefined);
        }
      }
    }
  );
  return true;
}

function feedFilePath(dataDir = getPushDataDir()): string {
  return path.join(dataDir, "feed.json");
}

function normalizeUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("/api/pocket/media/")) return trimmed.slice(0, 500);
  try {
    const u = new URL(trimmed);
    if (u.protocol === "https:" || u.protocol === "http:") {
      return u.toString().slice(0, 800);
    }
  } catch {
    // invalid URL
  }
  return undefined;
}

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9äöüß]+/g, " ")
    .trim();
}

export function loadFeedStore(dataDir = getPushDataDir(), nowMs = Date.now()): FeedStoreFile {
  try {
    const raw = JSON.parse(fs.readFileSync(feedFilePath(dataDir), "utf8")) as Partial<FeedStoreFile>;
    const items = (Array.isArray(raw.items) ? raw.items : []).filter((it) => !isFeedItemOver(it, nowMs));
    const preferences = Array.isArray(raw.preferences)
      ? capPreferences(raw.preferences.filter((p): p is string => typeof p === "string" && p.trim().length > 0))
      : [];
    const lastVisitedAt = typeof raw.lastVisitedAt === "number" ? raw.lastVisitedAt : 0;
    return { items, preferences, lastVisitedAt };
  } catch {
    return { items: [], preferences: [], lastVisitedAt: 0 };
  }
}

export function saveFeedStore(store: FeedStoreFile, dataDir = getPushDataDir()): void {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const fp = feedFilePath(dataDir);
  const tmp = `${fp}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
  const now = Date.now();
  const liked = store.items.filter((item) => item.liked);
  const nonLiked = store.items
    .filter((item) => !item.liked && now - item.createdAt < RETENTION_MS)
    .slice(0, MAX_FEED_ITEMS); // favourites do not count: many of them must not crowd out new cards
  const pruned = [...liked, ...nonLiked].sort((a, b) => b.createdAt - a.createdAt);
  fs.writeFileSync(
    tmp,
    JSON.stringify(
      {
        items: pruned,
        preferences: capPreferences(store.preferences),
        lastVisitedAt: store.lastVisitedAt || 0,
      },
      null,
      2
    ) + "\n",
    { mode: 0o600 }
  );
  fs.renameSync(tmp, fp);
}

export function publishFeedItem(
  input: Record<string, unknown>,
  dataDir = getPushDataDir(),
  nowMs = Date.now()
): { ok: true; item: FeedItem; deduplicated?: boolean } | { ok: false; error: string } {
  const title = typeof input.title === "string" ? input.title.replace(/\s+/g, " ").trim().slice(0, 140) : "";
  const body = typeof input.body === "string" ? input.body.trim().slice(0, 900) : "";
  if (!title || !body) {
    return { ok: false, error: "title_and_body_required" };
  }
  const botRaw = typeof input.bot === "string" ? input.bot.trim() : "nova-chief";
  const bot = SAFE_BOT_RE.test(botRaw) ? botRaw : "nova-chief";
  if (isBotPrivateOnServer(bot)) {
    return { ok: false, error: "private_bot_blocked" };
  }
  const catRaw = typeof input.category === "string" ? input.category.trim().toLowerCase() : "idea";
  const category: FeedCategory = VALID_CATEGORIES.has(catRaw as FeedCategory)
    ? (catRaw as FeedCategory)
    : "idea";

  let highlight: FeedHighlightBox | undefined;
  const rawHl = input.highlight;
  if (rawHl && typeof rawHl === "object") {
    const h = rawHl as Record<string, unknown>;
    const hTitle = typeof h.title === "string" ? h.title.trim().slice(0, 120) : "";
    if (hTitle) {
      const toneRaw = typeof h.tone === "string" ? h.tone.trim().toLowerCase() : "info";
      highlight = {
        title: hTitle,
        ...(typeof h.badge === "string" && h.badge.trim() ? { badge: h.badge.trim().slice(0, 40) } : {}),
        ...(typeof h.subtitle === "string" && h.subtitle.trim() ? { subtitle: h.subtitle.trim().slice(0, 180) } : {}),
        tone: toneRaw === "warn" || toneRaw === "accent" ? toneRaw : "info",
      };
    }
  }

  const store = loadFeedStore(dataDir, nowMs);
  const titleKey = normalizeTitleKey(title);
  const existing = store.items.find((it) => {
    if (normalizeTitleKey(it.title) !== titleKey) return false;
    // Keep dismissed titles suppressed for the full 7-day retention window so ×-ed cards do not return on the next run
    const windowMs = it.dismissed ? RETENTION_MS : DEDUP_WINDOW_MS;
    return nowMs - it.createdAt < windowMs;
  });
  if (existing) {
    return { ok: true, item: existing, deduplicated: true };
  }
  if (!ALWAYS_WANTED.has(category) && isUnwantedTitle(title, store.preferences)) {
    return { ok: false, error: "unwanted_topic" };
  }
  // Bots like to bring the same tip again under a new title, whatever became of the first one.
  if (
    !ALWAYS_WANTED.has(category) &&
    store.items.some((it) => !ALWAYS_WANTED.has(it.category) && nowMs - it.createdAt < RETENTION_MS && isSameTopic(title, it.title))
  ) {
    return { ok: false, error: "repeated_topic" };
  }

  const item: FeedItem = {
    id: `feed-${nowMs.toString(36)}-${crypto.randomBytes(4).toString("hex")}`,
    title,
    body,
    category,
    bot,
    ...(normalizeUrl(input.imageUrl) ? { imageUrl: normalizeUrl(input.imageUrl) } : {}),
    ...(highlight ? { highlight } : {}),
    ...(typeof input.actionLabel === "string" && input.actionLabel.trim()
      ? { actionLabel: input.actionLabel.trim().slice(0, 40) }
      : {}),
    ...(typeof input.actionPrompt === "string" && input.actionPrompt.trim()
      ? { actionPrompt: input.actionPrompt.trim().slice(0, 800) }
      : {}),
    ...(typeof input.discussPrompt === "string" && input.discussPrompt.trim()
      ? { discussPrompt: input.discussPrompt.trim().slice(0, 800) }
      : {}),
    ...(normalizeUrl(input.sourceUrl) ? { sourceUrl: normalizeUrl(input.sourceUrl) } : {}),
    liked: false,
    dismissed: false,
    createdAt: nowMs,
  };

  store.items.unshift(item);
  saveFeedStore(store, dataDir);
  return { ok: true, item };
}

function hasValidLocalBotToken(req: IncomingMessage, dataDir = getPushDataDir()): boolean {
  const header = req.headers["x-pocket-push-token"];
  const candidate = typeof header === "string" ? header.trim() : "";
  if (!candidate) return false;
  try {
    const stored = fs.readFileSync(path.join(dataDir, "bot-push-token"), "utf8").trim();
    if (!stored || candidate.length !== stored.length) return false;
    return crypto.timingSafeEqual(Buffer.from(candidate, "utf8"), Buffer.from(stored, "utf8"));
  } catch {
    return false;
  }
}

async function readJsonBody(req: IncomingMessage, maxBytes = 24_576): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) throw new Error("payload_too_large");
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw) as unknown;
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

export async function handlePocketFeedRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL
): Promise<boolean> {
  if (parsedUrl.pathname !== "/api/pocket/feed" && parsedUrl.pathname !== "/api/pocket/feed/refresh") {
    return false;
  }
  const method = (req.method || "GET").toUpperCase();

  if (parsedUrl.pathname === "/api/pocket/feed/refresh") {
    if (method !== "POST") {
      sendJson(res, 405, { error: "method_not_allowed" });
      return true;
    }
    if (!isSameOriginRequest(req)) {
      sendJson(res, 403, { error: "forbidden_origin" });
      return true;
    }
    if (!(await verifyHermesSession(req, config))) {
      sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
      return true;
    }
    const started = triggerSilentFeedRefresh();
    sendJson(res, 200, { ok: true, started, refreshing: true });
    return true;
  }

  // Bots publish locally via bin/publish-feed using X-Pocket-Push-Token
  if (method === "POST" && hasValidLocalBotToken(req)) {
    try {
      const body = await readJsonBody(req);
      const result = publishFeedItem(body);
      const skipReason = result.ok ? undefined : SKIP_REASONS[result.error];
      if (skipReason) {
        // Not an error for the bot: it reads the answer and picks another topic.
        sendJson(res, 200, { ok: true, skipped: true, reason: skipReason });
        return true;
      }
      if (!result.ok) {
        sendJson(res, 400, { error: result.error });
        return true;
      }
      sendJson(res, 200, { ok: true, item: result.item, deduplicated: Boolean(result.deduplicated) });
      return true;
    } catch {
      sendJson(res, 400, { error: "bad_request" });
      return true;
    }
  }

  if (method !== "GET" && !isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "forbidden_origin" });
    return true;
  }
  if (!(await verifyHermesSession(req, config))) {
    sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }

  if (method === "GET") {
    const store = loadFeedStore();
    const visible = store.items.filter((it) => !it.dismissed && (!it.bot || !isBotPrivateOnServer(it.bot)));
    const unreadCount = visible.filter((it) => it.createdAt > (store.lastVisitedAt || 0)).length;
    sendJson(res, 200, {
      ok: true,
      items: visible,
      preferences: store.preferences,
      unreadCount,
      lastVisitedAt: store.lastVisitedAt || 0,
      refreshing: feedRefreshRunning && Date.now() - feedRefreshStartedAt < 180_000,
      lastRefreshAt: feedLastRefreshAt,
      lastRefreshAdded: feedLastRefreshAdded,
      lastRefreshError: feedLastRefreshError,
    });
    return true;
  }

  if (method === "POST") {
    try {
      const body = await readJsonBody(req);
      const result = publishFeedItem(body);
      if (!result.ok) {
        sendJson(res, 400, { error: result.error });
        return true;
      }
      sendJson(res, 200, { ok: true, item: result.item, deduplicated: Boolean(result.deduplicated) });
      return true;
    } catch {
      sendJson(res, 400, { error: "bad_request" });
      return true;
    }
  }

  if (method === "PATCH") {
    try {
      const body = await readJsonBody(req);
      const store = loadFeedStore();
      if (body.markSeen === true) {
        store.lastVisitedAt = Date.now();
        saveFeedStore(store);
        sendJson(res, 200, { ok: true, lastVisitedAt: store.lastVisitedAt });
        return true;
      }
      if (typeof body.addPreference === "string" && body.addPreference.trim()) {
        const pref = body.addPreference.replace(/\s+/g, " ").trim().slice(0, 140);
        if (!store.preferences.includes(pref)) {
          store.preferences = capPreferences([pref, ...store.preferences]);
        }
        saveFeedStore(store);
        sendJson(res, 200, { ok: true, preferences: store.preferences });
        return true;
      }
      if (typeof body.removePreference === "string") {
        store.preferences = store.preferences.filter((p) => p !== body.removePreference);
        saveFeedStore(store);
        sendJson(res, 200, { ok: true, preferences: store.preferences });
        return true;
      }
      const id = typeof body.id === "string" ? body.id.trim() : "";
      if (typeof body.verdict === "string") {
        const verdict = body.verdict as FeedVerdict;
        if (!VERDICTS.has(verdict)) {
          sendJson(res, 400, { error: "bad_verdict" });
          return true;
        }
        const judged = applyFeedVerdict(store, id, verdict);
        if (!judged) {
          sendJson(res, 404, { error: "not_found" });
          return true;
        }
        saveFeedStore(store);
        sendJson(res, 200, { ok: true, item: judged, preferences: store.preferences });
        return true;
      }
      // Older app versions that are still open send single flags.
      const item = store.items.find((it) => it.id === id);
      if (!item) {
        sendJson(res, 404, { error: "not_found" });
        return true;
      }
      if (typeof body.liked === "boolean") setLiked(item, body.liked);
      if (typeof body.dismissed === "boolean") item.dismissed = body.dismissed;
      saveFeedStore(store);
      sendJson(res, 200, { ok: true, item });
      return true;
    } catch {
      sendJson(res, 400, { error: "bad_request" });
      return true;
    }
  }

  if (method === "DELETE") {
    const id = (parsedUrl.searchParams.get("id") || "").trim();
    const store = loadFeedStore();
    const item = store.items.find((it) => it.id === id);
    if (item) {
      item.dismissed = true;
      saveFeedStore(store);
    }
    sendJson(res, 200, { ok: true });
    return true;
  }

  sendJson(res, 405, { error: "method_not_allowed" });
  return true;
}
