import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import type { ServerConfig } from "./config.js";
import { appendAutonomousGuidance } from "../shared/botAutonomy.js";
import { syncGuidanceToAllProfiles } from "./guidanceSync.js";
import { isOwnSecretName, shareTargets } from "./sharedSecret.js";
import { ONE_PASSWORD_TOKEN, handleOnePasswordRoute } from "./onePassword.js";
import { handlePocketBrowserDesktopRoute, handlePocketBrowserTextRoute } from "./browserDesktop.js";
import { handlePocketChecklistsRoute } from "./checklists.js";
import { handlePocketFilesRoute } from "./sharedFiles.js";
import { handlePocketGroupAvatarsRoute } from "./groupAvatars.js";
import { handlePocketImageGenRoute } from "./imageGen.js";
import { handlePocketLinkPreviewRoute } from "./linkPreview.js";
import { handlePocketMemoryRoute } from "./botMemory.js";
import { handlePocketTtsRoute } from "./piperTts.js";
import { handlePocketApprovalsRoute } from "./approvals.js";
import { handleAutoHandoverRoute } from "./autoHandover.js";
import { handlePocketBotActivityRoute } from "./botActivity.js";
import { handlePocketBotChatRoute } from "./botChat.js";
import { handlePocketFeedRoute } from "./feed.js";
import { slimMessagesBody } from "./slimMessages.js";
import { dropCredentialPreviews } from "./credentialPreviews.js";
import { handlePocketRoutineUsageRoute } from "./routineUsage.js";
import { handlePocketInsightsRoute } from "./insights.js";
import { handlePocketBotAccessRoute } from "./botAccess.js";
import { handlePocketGroupPreviewsRoute } from "./groupPreviews.js";
import { handlePocketSelfCheckRoute } from "./selfCheck.js";
import { handlePocketBrowserAssignRoute } from "./browserConfig.js";
import { handlePocketBotStyleRoute } from "./botStyle.js";
import { handlePocketBackupRoute } from "./appBackup.js";
import { handlePocketUsageRoute } from "./usageStats.js";
import { handlePocketMediaRoute } from "./media.js";
import { handlePocketPagesRoute } from "./pages.js";
import { handleBoard } from "./taskBoard.js";
import { handlePocketPreferencesRoute } from "./preferences.js";
import { handlePocketReactionsRoute } from "./reactions.js";
import { handlePocketShareRoute } from "./share.js";
import { handlePocketShortcutRoute } from "./shortcuts.js";
import { handlePocketTranscribeRoute } from "./transcribe.js";
import { handlePocketUpdateRoute } from "./updater.js";
import {
  handlePocketPushRoute,
  isBotPrivateOnServer,
  setBotPrivateInPushStore,
} from "./push.js";
import {
  adaptSetCookieHeader,
  isAllowedHermesPath,
  isClientHttps,
  isSameOriginRequest,
} from "./security.js";

const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MiB limit for JSON API payloads
const MAX_UPLOAD_BODY_BYTES = 18 * 1024 * 1024; // 18 MiB limit for /api/chat/file-upload (Hermes cap: 16 MiB)

async function readBody(req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<Buffer | undefined> {
  const method = (req.method || "GET").toUpperCase();
  if (method === "GET" || method === "HEAD") return undefined;

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error("BODY_TOO_LARGE");
    }
    chunks.push(buf);
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

/** A JSON object from the request body; anything else throws. */
function parseObject(raw: Buffer | undefined): Record<string, unknown> {
  if (!raw) return {};
  const parsed = JSON.parse(raw.toString("utf8")) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("INVALID_JSON");
  return parsed as Record<string, unknown>;
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

const ENV_KEY_PATTERN = /^[A-Z][A-Z0-9_]{1,63}$/;
const PROVIDER_SLUG_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const SAFE_PROFILE_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

/** Hermes accepts a list or, for a single fallback, just the entry itself. */
function fallbackEntries(raw: unknown): unknown[] {
  return Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : [];
}

/** Entries that are already saved keep their extra settings (own address, name of the key), which the app never sees. */
function withSavedFallbackSettings(wanted: Array<{ provider: string; model: string }>, saved: unknown): unknown[] {
  const left = fallbackEntries(saved) as Array<Record<string, unknown> | null>;
  return wanted.map((entry) => {
    const i = left.findIndex(
      (s) => String(s?.provider ?? "").trim() === entry.provider && String(s?.model ?? "").trim() === entry.model
    );
    return i < 0 ? entry : left.splice(i, 1)[0];
  });
}

function normalizeFallbackList(raw: unknown): Array<{ provider: string; model: string }> {
  const out: Array<{ provider: string; model: string }> = [];
  for (const item of fallbackEntries(raw)) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const provider = typeof rec.provider === "string" ? rec.provider.trim() : "";
    const model = typeof rec.model === "string" ? rec.model.trim() : "";
    if (!provider || !model) continue;
    if (!PROVIDER_SLUG_PATTERN.test(provider) || model.length > 160) continue;
    out.push({ provider, model });
    if (out.length >= 20) break;
  }
  return out;
}

async function handlePocketFallback(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL
): Promise<void> {
  const method = (req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "PUT") {
    sendJson(res, 405, { error: "method_not_allowed", detail: "Methode nicht erlaubt." });
    return;
  }
  if (!isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "forbidden_origin", detail: "Cross-Origin-Anfrage abgelehnt." });
    return;
  }

  const profile = parsedUrl.searchParams.get("profile")?.trim() || "";
  if (profile && !SAFE_PROFILE_RE.test(profile)) {
    sendJson(res, 400, { error: "invalid_profile", detail: "Ungültiger Profilname." });
    return;
  }
  const upstreamHeaders: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": "hermes-pocket-bff/0.1",
  };
  if (req.headers.cookie) {
    upstreamHeaders.Cookie = String(req.headers.cookie);
  }

  // Read the request first: a body that is too large or broken is the caller's error, not Hermes's.
  let parsedBody: Record<string, unknown> = {};
  if (method === "PUT") {
    try {
      parsedBody = parseObject(await readBody(req, 64 * 1024));
    } catch (err) {
      const tooLarge = err instanceof Error && err.message === "BODY_TOO_LARGE";
      sendJson(res, tooLarge ? 413 : 400, {
        error: tooLarge ? "payload_too_large" : "bad_request",
        detail: tooLarge ? "Anfrage zu groß." : "Ungültiges JSON.",
      });
      return;
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    // PUT: strictly validate fallback_providers before anything is sent to Hermes.
    if (method === "PUT" && !Array.isArray(parsedBody.fallback_providers)) {
      sendJson(res, 400, {
        error: "invalid_fallback",
        detail: "fallback_providers muss eine Liste sein.",
      });
      return;
    }

    const readQs = new URLSearchParams({ include_defaults: "false" });
    if (profile) readQs.set("profile", profile);
    const currentRes = await fetch(`${config.hermesBaseUrl}/api/config?${readQs.toString()}`, {
      method: "GET",
      headers: upstreamHeaders,
      redirect: "manual",
      signal: controller.signal,
    });
    if (!currentRes.ok) {
      const text = await currentRes.text();
      res.writeHead(currentRes.status, {
        "Content-Type": currentRes.headers.get("content-type") || "application/json",
        "Cache-Control": "no-store",
      });
      res.end(text);
      return;
    }
    const cfg = (await currentRes.json()) as Record<string, unknown>;

    if (method === "GET") {
      const fallback_providers = normalizeFallbackList(cfg?.fallback_providers);
      sendJson(res, 200, {
        ok: true,
        profile: profile || "default",
        fallback_providers,
      });
      return;
    }

    const sanitized = normalizeFallbackList(parsedBody.fallback_providers);
    const qs = new URLSearchParams();
    if (profile) qs.set("profile", profile);
    const putUrl = `${config.hermesBaseUrl}/api/config${qs.toString() ? `?${qs.toString()}` : ""}`;

    const upstreamRes = await fetch(putUrl, {
      method: "PUT",
      headers: {
        ...upstreamHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...(profile ? { profile } : {}),
        config: { fallback_providers: withSavedFallbackSettings(sanitized, cfg?.fallback_providers) },
      }),
      redirect: "manual",
      signal: controller.signal,
    });
    if (!upstreamRes.ok) {
      const text = await upstreamRes.text();
      res.writeHead(upstreamRes.status, {
        "Content-Type": upstreamRes.headers.get("content-type") || "application/json",
        "Cache-Control": "no-store",
      });
      res.end(text);
      return;
    }
    sendJson(res, 200, {
      ok: true,
      profile: profile || "default",
      fallback_providers: sanitized,
    });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "AbortError";
    sendJson(res, isTimeout ? 504 : 502, {
      error: isTimeout ? "upstream_timeout" : "upstream_unreachable",
      detail: "Hermes-Konfiguration konnte nicht erreicht werden.",
    });
  } finally {
    clearTimeout(timeout);
  }
}

const HERMES_LLM_PROVIDER_KEYS = new Set([
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "OPENROUTER_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "XAI_API_KEY",
  "DEEPSEEK_API_KEY",
  "MISTRAL_API_KEY",
  "GROQ_API_KEY",
  ONE_PASSWORD_TOKEN, // read from the file by Hermes and bin/find-login, no need in every terminal
]);

async function registerEnvPassthrough(
  config: ServerConfig,
  upstreamHeaders: Record<string, string>,
  profile: string,
  key: string
): Promise<boolean> {
  if (HERMES_LLM_PROVIDER_KEYS.has(key)) return false;
  try {
    const getQs = new URLSearchParams({ include_defaults: "false" });
    if (profile) getQs.set("profile", profile);
    const getRes = await fetch(`${config.hermesBaseUrl}/api/config?${getQs.toString()}`, {
      method: "GET",
      headers: { Accept: "application/json", ...(upstreamHeaders.Cookie ? { Cookie: upstreamHeaders.Cookie } : {}) },
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (!getRes.ok) return false;
    const cfg = (await getRes.json()) as Record<string, unknown>;
    const terminal =
      cfg.terminal && typeof cfg.terminal === "object"
        ? (cfg.terminal as Record<string, unknown>)
        : {};
    const existing = Array.isArray(terminal.env_passthrough)
      ? terminal.env_passthrough.filter((v): v is string => typeof v === "string")
      : [];
    if (existing.includes(key)) return true;

    const putQs = new URLSearchParams();
    if (profile) putQs.set("profile", profile);
    const putRes = await fetch(
      `${config.hermesBaseUrl}/api/config${putQs.toString() ? `?${putQs.toString()}` : ""}`,
      {
        method: "PUT",
        headers: upstreamHeaders,
        body: JSON.stringify({
          ...(profile ? { profile } : {}),
          config: {
            terminal: {
              env_passthrough: [...existing, key],
            },
          },
        }),
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      }
    );
    return putRes.ok;
  } catch {
    return false;
  }
}

/** Gives the other public bots the same login, so none of them has to ask again. Never throws. */
async function shareSecret(
  config: ServerConfig,
  upstreamHeaders: Record<string, string>,
  asking: string,
  key: string,
  value: string
): Promise<{ sharedWith: string[]; shareFailed: string[] }> {
  const sharedWith: string[] = [];
  const shareFailed: string[] = [];
  try {
    const list = await fetch(`${config.hermesBaseUrl}/api/env?${new URLSearchParams({ profile: asking })}`, {
      headers: { Accept: "application/json", ...(upstreamHeaders.Cookie ? { Cookie: upstreamHeaders.Cookie } : {}) },
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (!list.ok || !isOwnSecretName(await list.json(), key)) return { sharedWith, shareFailed };
  } catch {
    return { sharedWith, shareFailed };
  }
  await Promise.all(
    shareTargets(asking, isBotPrivateOnServer).map(async (name) => {
      try {
        const saved = await fetch(`${config.hermesBaseUrl}/api/env?${new URLSearchParams({ profile: name })}`, {
          method: "PUT",
          headers: upstreamHeaders,
          body: JSON.stringify({ key, value, profile: name }),
          redirect: "manual",
          signal: AbortSignal.timeout(15_000),
        });
        if (!saved.ok) throw new Error(String(saved.status));
        await registerEnvPassthrough(config, upstreamHeaders, name, key);
        sharedWith.push(name);
      } catch {
        shareFailed.push(name);
      }
    })
  );
  return { sharedWith: sharedWith.sort(), shareFailed: shareFailed.sort() };
}

async function handlePocketSecret(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL
): Promise<void> {
  const method = (req.method || "GET").toUpperCase();
  if (method !== "PUT") {
    sendJson(res, 405, { error: "method_not_allowed", detail: "Nur PUT erlaubt (Write-Only)." });
    return;
  }
  if (!isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "forbidden_origin", detail: "Cross-Origin-Anfrage abgelehnt." });
    return;
  }

  let parsedBody: Record<string, unknown> = {};
  try {
    const rawBody = await readBody(req, 32 * 1024);
    parsedBody = parseObject(rawBody);
  } catch {
    sendJson(res, 400, { error: "bad_request", detail: "Ungültiger Request-Body." });
    return;
  }

  const key = typeof parsedBody.key === "string" ? parsedBody.key.trim().toUpperCase() : "";
  const value = typeof parsedBody.value === "string" ? parsedBody.value : "";
  const profile =
    (typeof parsedBody.profile === "string" ? parsedBody.profile.trim() : "") ||
    parsedUrl.searchParams.get("profile")?.trim() ||
    "";

  if (profile && !SAFE_PROFILE_RE.test(profile)) {
    sendJson(res, 400, { error: "invalid_profile", detail: "Ungültiger Profilname." });
    return;
  }
  if (!ENV_KEY_PATTERN.test(key)) {
    sendJson(res, 400, {
      error: "invalid_key",
      detail: "Schlüsselname muss aus Großbuchstaben, Ziffern und Unterstrichen bestehen (z. B. GITHUB_TOKEN).",
    });
    return;
  }
  if (!value.trim() || value.length > 8192) {
    sendJson(res, 400, { error: "invalid_value", detail: "Bitte einen gültigen Wert eingeben." });
    return;
  }

  const upstreamHeaders: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
    "User-Agent": "hermes-pocket-bff/0.1",
  };
  if (req.headers.cookie) {
    upstreamHeaders.Cookie = String(req.headers.cookie);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const qs = new URLSearchParams();
    if (profile) qs.set("profile", profile);
    const putUrl = `${config.hermesBaseUrl}/api/env${qs.toString() ? `?${qs.toString()}` : ""}`;
    const upstreamRes = await fetch(putUrl, {
      method: "PUT",
      headers: upstreamHeaders,
      body: JSON.stringify({
        key,
        value,
        ...(profile ? { profile } : {}),
      }),
      redirect: "manual",
      signal: controller.signal,
    });
    if (!upstreamRes.ok) {
      const text = await upstreamRes.text();
      res.writeHead(upstreamRes.status, {
        "Content-Type": upstreamRes.headers.get("content-type") || "application/json",
        "Cache-Control": "no-store",
      });
      res.end(text);
      return;
    }
    const passthroughRegistered = await registerEnvPassthrough(
      config,
      upstreamHeaders,
      profile,
      key
    );
    const effectiveProfile = profile || "default";
    const envPathHint =
      effectiveProfile === "default"
        ? "~/.hermes/.env"
        : `~/.hermes/profiles/${effectiveProfile}/.env`;
    const shared =
      parsedBody.shared === true && !isBotPrivateOnServer(effectiveProfile)
        ? await shareSecret(config, upstreamHeaders, effectiveProfile, key, value)
        : { sharedWith: [], shareFailed: [] };
    sendJson(res, 200, {
      ok: true,
      key,
      profile: effectiveProfile,
      passthroughRegistered,
      envPathHint,
      ...shared,
    });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "AbortError";
    sendJson(res, isTimeout ? 504 : 502, {
      error: isTimeout ? "upstream_timeout" : "upstream_unreachable",
      detail: "Hermes konnte den Schlüssel nicht speichern.",
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function handlePocketPrivacy(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL
): Promise<void> {
  const method = (req.method || "GET").toUpperCase();
  if (method !== "PUT") {
    sendJson(res, 405, { error: "method_not_allowed", detail: "Nur PUT erlaubt." });
    return;
  }
  if (!isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "forbidden_origin", detail: "Cross-Origin-Anfrage abgelehnt." });
    return;
  }

  let parsedBody: Record<string, unknown> = {};
  try {
    const rawBody = await readBody(req, 16 * 1024);
    parsedBody = parseObject(rawBody);
  } catch {
    sendJson(res, 400, { error: "bad_request", detail: "Ungültiger Request-Body." });
    return;
  }

  const isPrivate = Boolean(parsedBody.private);
  const profile =
    (typeof parsedBody.profile === "string" ? parsedBody.profile.trim() : "") ||
    parsedUrl.searchParams.get("profile")?.trim() ||
    "";

  if (!profile || profile === "default" || !SAFE_PROFILE_RE.test(profile)) {
    sendJson(res, 400, {
      error: "invalid_profile",
      detail: "Nur benannte Bot-Profile können isoliert werden.",
    });
    return;
  }

  const upstreamHeaders: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
    "User-Agent": "hermes-pocket-bff/0.1",
  };
  if (req.headers.cookie) {
    upstreamHeaders.Cookie = String(req.headers.cookie);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const qs = new URLSearchParams({ profile });
    const putUrl = `${config.hermesBaseUrl}/api/config?${qs.toString()}`;
    const upstreamRes = await fetch(putUrl, {
      method: "PUT",
      headers: upstreamHeaders,
      body: JSON.stringify({
        profile,
        config: {
          agent: {
            bot_mode_protocol: !isPrivate,
          },
        },
      }),
      redirect: "manual",
      signal: controller.signal,
    });
    if (!upstreamRes.ok) {
      const text = await upstreamRes.text();
      res.writeHead(upstreamRes.status, {
        "Content-Type": upstreamRes.headers.get("content-type") || "application/json",
        "Cache-Control": "no-store",
      });
      res.end(text);
      return;
    }
    setBotPrivateInPushStore(profile, isPrivate);
    syncGuidanceToAllProfiles();
    sendJson(res, 200, { ok: true, profile, private: isPrivate });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "AbortError";
    sendJson(res, isTimeout ? 504 : 502, {
      error: isTimeout ? "upstream_timeout" : "upstream_unreachable",
      detail: "Hermes-Konfiguration konnte nicht aktualisiert werden.",
    });
  } finally {
    clearTimeout(timeout);
  }
}

const SAFE_BOT_COMMAND_ALLOWLIST = [
  "execute_code",
  "script execution via -e/-c flag",
  "script execution via heredoc",
  "shell command via -c/-lc flag",
  "stop/restart system service",
];

async function bootstrapNewProfileDefaults(
  config: ServerConfig,
  cookieHeader: string | undefined,
  profileName: string
): Promise<void> {
  if (!profileName || profileName === "default" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(profileName)) {
    return;
  }

  // 1. Apply autonomous execution defaults + safe, non-destructive command_allowlist
  // (never includes deletions/SSH/gateway stops; mail & deletions remain protected)
  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": "hermes-pocket-bff/0.1",
    };
    if (cookieHeader) headers.Cookie = cookieHeader;
    const qs = new URLSearchParams({ profile: profileName });
    await fetch(`${config.hermesBaseUrl}/api/config?${qs.toString()}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        profile: profileName,
        config: {
          agent: {
            task_completion_guidance: true,
            tool_use_enforcement: "auto",
          },
          approvals: {
            mode: "smart",
            timeout: 120,
            mcp_reload_confirm: false,
          },
          command_allowlist: SAFE_BOT_COMMAND_ALLOWLIST,
        },
      }),
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    // Non-fatal
  }

  // 2. Sync shared pocket-push & pocket-secret skills + ensure autonomous SOUL.md guidance
  try {
    const hermesHome = process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
    const profileDir = path.join(hermesHome, "profiles", profileName);
    const targetSkillsDir = path.join(profileDir, "skills");
    if (!fs.existsSync(profileDir)) {
      return;
    }
    for (const skillName of ["pocket-push", "pocket-secret", "pocket-shopping", "pocket-page"]) {
      const src = path.join(hermesHome, "skills", skillName, "SKILL.md");
      if (!fs.existsSync(src)) continue;
      const dstDir = path.join(targetSkillsDir, skillName);
      fs.mkdirSync(dstDir, { recursive: true });
      fs.copyFileSync(src, path.join(dstDir, "SKILL.md"));
    }

    const soulPath = path.join(profileDir, "SOUL.md");
    const existingSoul = fs.existsSync(soulPath) ? fs.readFileSync(soulPath, "utf8") : "";
    const updatedSoul = appendAutonomousGuidance(existingSoul, isBotPrivateOnServer(profileName));
    if (updatedSoul !== existingSoul.trim()) {
      fs.writeFileSync(soulPath, `${updatedSoul}\n`, "utf8");
    }
  } catch {
    // Non-fatal
  }
}

export interface PocketProfileMeta {
  private?: boolean;
  chief?: boolean;
  pinned?: boolean;
  botTitle?: string;
}

const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

/**
 * Reads `ui_meta.hermes-pocket` flags (`private`, `chief`, `pinned`) from a
 * Hermes profile's `profile.yaml` (and falls back to `config.yaml`
 * `bot_mode_protocol: false` / server push store for private isolation).
 * Ensures fresh PWA installs / new devices hydrate Chief, Pinned and Private
 * bots immediately even if Hermes's REST `GET /api/profiles` omits `ui_meta`.
 */
const pocketMetaCache = new Map<string, { profMtime: number; cfgMtime: number; meta: PocketProfileMeta }>();

function safeStatMtime(fp: string): number {
  try {
    return fs.statSync(fp).mtimeMs;
  } catch {
    return -1;
  }
}

export function readPocketProfileMeta(
  profileName: string,
  hermesHomeOverride?: string
): PocketProfileMeta {
  const clean = profileName.trim();
  if (!clean || clean === "default" || !SAFE_PROFILE_NAME_RE.test(clean)) {
    return {};
  }

  const hermesHome =
    hermesHomeOverride ||
    process.env.HERMES_HOME?.trim() ||
    path.join(os.homedir(), ".hermes");
  const profileDir = path.join(hermesHome, "profiles", clean);
  const profileYamlPath = path.join(profileDir, "profile.yaml");
  const configPath = path.join(profileDir, "config.yaml");
  const profMtime = safeStatMtime(profileYamlPath);
  const cfgMtime = safeStatMtime(configPath);
  const cacheKey = `${hermesHome}\0${clean}`;
  const cached = pocketMetaCache.get(cacheKey);
  if (cached && cached.profMtime === profMtime && cached.cfgMtime === cfgMtime) {
    // Still honor push-store private overrides dynamically without re-reading YAML from disk
    if (!hermesHomeOverride && cached.meta.private !== true && isBotPrivateOnServer(clean)) {
      return { ...cached.meta, private: true };
    }
    return { ...cached.meta };
  }

  const out: PocketProfileMeta = {};

  try {
    if (profMtime >= 0) {
      const lines = fs.readFileSync(profileYamlPath, "utf8").split(/\r?\n/);
      let inUiMeta = false;
      let uiMetaIndent = -1;
      let activeSection: "pocket" | "bots" | null = null;
      let sectionIndent = -1;

      for (const line of lines) {
        if (!line.trim() || line.trim().startsWith("#")) continue;
        const indent = line.length - line.trimStart().length;
        const trimmed = line.trim();

        if (!inUiMeta) {
          if (/^ui_meta\s*:\s*$/.test(trimmed)) {
            inUiMeta = true;
            uiMetaIndent = indent;
          }
          continue;
        }

        if (indent <= uiMetaIndent) {
          inUiMeta = false;
          activeSection = null;
          continue;
        }

        if (activeSection !== null && indent <= sectionIndent) {
          activeSection = null;
        }

        if (activeSection === null) {
          if (/^["']?hermes-pocket["']?\s*:\s*$/.test(trimmed)) {
            activeSection = "pocket";
            sectionIndent = indent;
          } else if (/^["']?hermes-bots["']?\s*:\s*$/.test(trimmed)) {
            activeSection = "bots";
            sectionIndent = indent;
          }
          continue;
        }

        if (activeSection === "pocket") {
          const match = trimmed.match(/^(private|chief|pinned)\s*:\s*(true|false)\b/i);
          if (match) {
            const key = match[1].toLowerCase() as "private" | "chief" | "pinned";
            out[key] = match[2].toLowerCase() === "true";
          }
        } else if (activeSection === "bots") {
          const titleMatch = trimmed.match(/^title\s*:\s*(.+)$/);
          if (titleMatch?.[1]) {
            const rawVal = titleMatch[1].trim().replace(/^["']|["']$/g, "").trim();
            if (rawVal) out.botTitle = rawVal;
          }
        }
      }
    }

    if (out.private !== true && cfgMtime >= 0) {
      const cfgText = fs.readFileSync(configPath, "utf8");
      if (/^\s*bot_mode_protocol\s*:\s*false\b/m.test(cfgText)) {
        out.private = true;
      }
    }
  } catch {
    // Non-fatal
  }

  if (pocketMetaCache.size > 200) pocketMetaCache.clear();
  pocketMetaCache.set(cacheKey, { profMtime, cfgMtime, meta: { ...out } });

  if (!hermesHomeOverride && out.private !== true && isBotPrivateOnServer(clean)) {
    out.private = true;
  }

  return out;
}

export function enrichProfilesPayloadWithPocketMeta(
  rawJson: string,
  hermesHomeOverride?: string
): string {
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    const isArrayRoot = Array.isArray(parsed);
    const list = isArrayRoot
      ? (parsed as Array<Record<string, unknown>>)
      : parsed &&
          typeof parsed === "object" &&
          Array.isArray((parsed as { profiles?: unknown }).profiles)
        ? ((parsed as { profiles: Array<Record<string, unknown>> }).profiles)
        : null;
    if (!list) return rawJson;

    let mutated = false;
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const name = typeof item.name === "string" ? item.name.trim() : "";
      if (!name || name === "default") continue;

      const diskMeta = readPocketProfileMeta(name, hermesHomeOverride);
      if (
        diskMeta.private === undefined &&
        diskMeta.chief === undefined &&
        diskMeta.pinned === undefined &&
        diskMeta.botTitle === undefined
      ) {
        continue;
      }

      const existingUiMeta =
        item.ui_meta && typeof item.ui_meta === "object" && !Array.isArray(item.ui_meta)
          ? { ...(item.ui_meta as Record<string, unknown>) }
          : {};
      const existingPocket =
        existingUiMeta["hermes-pocket"] &&
        typeof existingUiMeta["hermes-pocket"] === "object" &&
        !Array.isArray(existingUiMeta["hermes-pocket"])
          ? { ...(existingUiMeta["hermes-pocket"] as Record<string, unknown>) }
          : {};

      const { botTitle, ...pocketFlags } = diskMeta;
      const mergedPocket: Record<string, unknown> = {
        ...pocketFlags,
        ...existingPocket,
      };
      // Disk private isolation always wins
      if (diskMeta.private === true) {
        mergedPocket.private = true;
      }

      if (Object.keys(mergedPocket).length > 0) {
        existingUiMeta["hermes-pocket"] = mergedPocket;
      }

      if (botTitle) {
        const existingBots =
          existingUiMeta["hermes-bots"] &&
          typeof existingUiMeta["hermes-bots"] === "object" &&
          !Array.isArray(existingUiMeta["hermes-bots"])
            ? { ...(existingUiMeta["hermes-bots"] as Record<string, unknown>) }
            : {};
        existingUiMeta["hermes-bots"] = { ...existingBots, title: botTitle };
        item.bot_title = botTitle;
        item.display_name = botTitle;
      }

      item.ui_meta = existingUiMeta;
      mutated = true;
    }

    return mutated ? JSON.stringify(parsed) : rawJson;
  } catch {
    return rawJson;
  }
}

export async function handleHermesHttpProxy(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig
): Promise<boolean> {
  const rawUrl = req.url || "/";
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl, "http://localhost");
  } catch {
    sendJson(res, 400, { error: "bad_request" });
    return true;
  }
  const pathname = parsedUrl.pathname;

  if (!pathname.startsWith("/api/") && !pathname.startsWith("/auth/")) {
    return false;
  }

  if (pathname === "/api/pocket/health" && (req.method || "GET").toUpperCase() === "GET") {
    sendJson(res, 200, {
      ok: true,
      service: "hermes-pocket",
      upstreamConfigured: Boolean(config.hermesBaseUrl),
    });
    return true;
  }

  if (pathname === "/api/pocket/fallback") {
    await handlePocketFallback(req, res, config, parsedUrl);
    return true;
  }

  if (pathname === "/api/pocket/secret") {
    await handlePocketSecret(req, res, config, parsedUrl);
    return true;
  }

  if (pathname === "/api/pocket/onepassword") return handleOnePasswordRoute(req, res, config);

  if (pathname === "/api/pocket/privacy") {
    await handlePocketPrivacy(req, res, config, parsedUrl);
    return true;
  }

  if (pathname.startsWith("/api/pocket/push/")) {
    return handlePocketPushRoute(req, res, config, pathname);
  }

  if (pathname === "/api/pocket/pages" || pathname.startsWith("/api/pocket/pages/")) {
    return handlePocketPagesRoute(req, res, config, pathname);
  }

  if (pathname === "/api/pocket/media" || pathname === "/api/pocket/media/list") {
    return handlePocketMediaRoute(req, res, config, parsedUrl);
  }

  if(pathname==="/api/pocket/board")return handleBoard(req,res,config);

  if (pathname === "/api/pocket/preferences") {
    return handlePocketPreferencesRoute(req, res, config, pathname);
  }

  if (pathname.startsWith("/api/pocket/checklists/")) {
    return handlePocketChecklistsRoute(req, res, config, pathname);
  }

  if (pathname === "/api/pocket/share") {
    return handlePocketShareRoute(req, res);
  }

  if (
    pathname === "/api/pocket/shortcut" ||
    pathname === "/api/pocket/shortcut/config" ||
    pathname === "/api/pocket/shortcut/rotate"
  ) {
    return handlePocketShortcutRoute(req, res, config, pathname);
  }

  if (pathname === "/api/pocket/update-check") {
    return handlePocketUpdateRoute(req, res, config, parsedUrl);
  }

  if (
    pathname === "/api/pocket/browser-desktop/text" ||
    pathname === "/api/pocket/browser-desktop/scroll" ||
    pathname === "/api/pocket/browser-desktop/record"
  ) {
    return handlePocketBrowserTextRoute(req, res, config, parsedUrl);
  }

  if (pathname === "/api/pocket/browser-desktop") {
    return handlePocketBrowserDesktopRoute(
      req,
      res,
      config,
      parsedUrl,
      (name) => readPocketProfileMeta(name).private === true
    );
  }

  if (pathname === "/api/pocket/transcribe") {
    return handlePocketTranscribeRoute(req, res, config, parsedUrl);
  }

  if (pathname.startsWith("/api/pocket/reactions/")) {
    return handlePocketReactionsRoute(req, res, config, pathname);
  }

  if (pathname === "/api/pocket/backup") {
    return handlePocketBackupRoute(req, res, config);
  }

  if (pathname === "/api/pocket/usage") {
    return handlePocketUsageRoute(req, res, config, parsedUrl);
  }

  if (pathname === "/api/pocket/bot-style") {
    return handlePocketBotStyleRoute(req, res, config, parsedUrl);
  }

  if (pathname === "/api/pocket/browser-assign") {
    return handlePocketBrowserAssignRoute(req, res, config, parsedUrl);
  }

  if (pathname === "/api/pocket/selfcheck") {
    return handlePocketSelfCheckRoute(req, res, config);
  }

  if (pathname === "/api/pocket/packages" || pathname === "/api/pocket/today") {
    return handlePocketInsightsRoute(req, res, config, pathname);
  }

  if (pathname === "/api/pocket/routine-usage") {
    return handlePocketRoutineUsageRoute(req, res, config, parsedUrl);
  }

  if (pathname === "/api/pocket/bot-chat") {
    return handlePocketBotChatRoute(req, res, config, parsedUrl);
  }

  if (pathname === "/api/pocket/feed" || pathname === "/api/pocket/feed/refresh") {
    return handlePocketFeedRoute(req, res, config, parsedUrl);
  }

  if (pathname === "/api/pocket/group-previews") {
    return handlePocketGroupPreviewsRoute(req, res, config);
  }

  if (pathname === "/api/pocket/bot-access") {
    return handlePocketBotAccessRoute(req, res, config, parsedUrl, (name) => readPocketProfileMeta(name).private === true);
  }

  if (pathname === "/api/pocket/bot-activity") {
    return handlePocketBotActivityRoute(req, res, config, parsedUrl, (name) => readPocketProfileMeta(name).private === true);
  }

  if (pathname === "/api/pocket/files") {
    return handlePocketFilesRoute(req, res, config, parsedUrl);
  }

  if (pathname === "/api/pocket/tts" || pathname === "/api/pocket/tts/voices" || pathname === "/api/pocket/tts/openai-key") {
    return handlePocketTtsRoute(req, res, config, pathname);
  }

  if (pathname === "/api/pocket/approvals" || pathname.startsWith("/api/pocket/approvals/")) {
    return handlePocketApprovalsRoute(req, res, config, pathname);
  }
  if (pathname === "/api/pocket/auto-handover") {
    return handleAutoHandoverRoute(req, res, config, pathname);
  }

  if (pathname === "/api/pocket/memory") {
    return handlePocketMemoryRoute(req, res, config, parsedUrl);
  }

  if (pathname === "/api/pocket/link-preview") {
    return handlePocketLinkPreviewRoute(req, res, config, parsedUrl);
  }

  if (pathname === "/api/pocket/imagegen") {
    return handlePocketImageGenRoute(req, res, config, parsedUrl);
  }

  if (pathname === "/api/pocket/group-avatars") {
    return handlePocketGroupAvatarsRoute(req, res, config, parsedUrl);
  }

  const method = (req.method || "GET").toUpperCase();
  if (!isAllowedHermesPath(method, pathname)) {
    sendJson(res, 404, { error: "not_found", detail: "Endpunkt nicht freigegeben." });
    return true;
  }

  if (!isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "forbidden_origin", detail: "Cross-Origin-Anfrage abgelehnt." });
    return true;
  }

  let body: Buffer | undefined;
  const maxBytes =
    pathname === "/api/chat/file-upload" || pathname === "/api/audio/transcribe"
      ? MAX_UPLOAD_BODY_BYTES
      : MAX_BODY_BYTES;
  try {
    body = await readBody(req, maxBytes);
  } catch (err) {
    if (err instanceof Error && err.message === "BODY_TOO_LARGE") {
      sendJson(res, 413, { error: "payload_too_large", detail: "Anfrage zu groß." });
      return true;
    }
    sendJson(res, 400, { error: "bad_request", detail: "Ungültiger Request-Body." });
    return true;
  }

  const upstreamUrl = `${config.hermesBaseUrl}${pathname}${parsedUrl.search}`;
  const upstreamHeaders: Record<string, string> = {
    Accept: String(req.headers.accept || "application/json"),
    "User-Agent": "hermes-pocket-bff/0.1",
  };
  if (req.headers["content-type"]) {
    upstreamHeaders["Content-Type"] = String(req.headers["content-type"]);
  }
  if (req.headers.cookie) {
    upstreamHeaders.Cookie = String(req.headers.cookie);
  }
  // Forward external host/proto on MCP OAuth start so Hermes generates a callback URL
  // reachable from the user's browser/iPhone (e.g. Tailscale Serve HTTPS origin).
  if (pathname.startsWith("/api/mcp/")) {
    const fwdHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").trim();
    if (fwdHost) {
      upstreamHeaders["X-Forwarded-Host"] = fwdHost;
      upstreamHeaders["X-Forwarded-Proto"] = isClientHttps(req, config.cookieSecure) ? "https" : "http";
    }
  }
  // Note: Intentionally omit browser Origin/Sec-Fetch-Site when talking server-to-server
  // to Hermes, after enforcing our own Same-Origin check above, matching Hermes's
  // cookie_origin_is_allowed contract for trusted local/proxy callers.

  const controller = new AbortController();
  const timeoutMs =
    pathname.startsWith("/api/messaging/platforms/") || pathname.startsWith("/api/mcp/")
      ? 65_000
      : 25_000;
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const upstreamRes = await fetch(upstreamUrl, {
      method,
      headers: upstreamHeaders,
      body: body ? new Uint8Array(body) : undefined,
      redirect: "manual",
      signal: controller.signal,
    });

    const clientHttps = isClientHttps(req, config.cookieSecure);
    const getSetCookie = (upstreamRes.headers as Headers & { getSetCookie?: () => string[] })
      .getSetCookie;
    const rawSetCookies = typeof getSetCookie === "function" ? getSetCookie.call(upstreamRes.headers) : [];

    const responseHeaders: Record<string, string | string[]> = {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    };

    const contentType = upstreamRes.headers.get("content-type");
    if (contentType) {
      responseHeaders["Content-Type"] = contentType;
    }

    const location = upstreamRes.status >= 300 && upstreamRes.status < 400 ? upstreamRes.headers.get("location") : null;
    if (location) {
      // Hermes's own internal address means nothing to the browser: keep the path only.
      responseHeaders.Location = location.startsWith(`${config.hermesBaseUrl}/`)
        ? location.slice(config.hermesBaseUrl.length)
        : location;
    }

    if (rawSetCookies.length > 0) {
      responseHeaders["Set-Cookie"] = rawSetCookies.map((cookie) =>
        adaptSetCookieHeader(cookie, clientHttps)
      );
    }

    // Hermes POST /auth/logout returns 302 -> /login; translate cleanly to JSON for our SPA
    if (pathname === "/auth/logout" && upstreamRes.status >= 300 && upstreamRes.status < 400) {
      responseHeaders["Content-Type"] = "application/json; charset=utf-8";
      res.writeHead(200, responseHeaders);
      res.end(JSON.stringify({ ok: true }));
      return true;
    }

    let resBuffer = Buffer.from(await upstreamRes.arrayBuffer());

    // A chat's stored messages: drop the model's bookkeeping the app never uses (see slimMessages.ts)
    if (method === "GET" && upstreamRes.ok && /^\/api\/sessions\/[^/]+\/messages$/.test(pathname)) {
      const slim = slimMessagesBody(resBuffer.toString("utf8"));
      if (slim !== null) resBuffer = Buffer.from(slim, "utf8");
    }

    if (pathname.startsWith("/api/messaging/platforms")) {
      const clean = dropCredentialPreviews(resBuffer.toString("utf8"));
      if (clean !== null) resBuffer = Buffer.from(clean, "utf8");
    }

    // Enrich GET /api/profiles with persisted ui_meta["hermes-pocket"] flags
    // (chief, pinned, private) from disk so fresh PWA installs / new devices
    // hydrate immediately without losing Chief or Private Vault isolation.
    if (method === "GET" && pathname === "/api/profiles" && upstreamRes.ok) {
      const enriched = enrichProfilesPayloadWithPocketMeta(resBuffer.toString("utf8"));
      resBuffer = Buffer.from(enriched, "utf8");
    }

    // Automatically equip newly created/imported Hermes profiles with safe non-destructive
    // command_allowlist + pocket-push & pocket-secret skills.
    if (method === "POST" && pathname === "/api/profiles" && upstreamRes.ok) {
      try {
        const created = JSON.parse(resBuffer.toString("utf8")) as { name?: unknown };
        if (typeof created?.name === "string" && created.name.trim()) {
          await bootstrapNewProfileDefaults(
            config,
            req.headers.cookie ? String(req.headers.cookie) : undefined,
            created.name.trim()
          );
        }
      } catch {
        // Non-fatal
      }
    }

    res.writeHead(upstreamRes.status, responseHeaders);
    res.end(resBuffer);
    return true;
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "AbortError";
    sendJson(res, isTimeout ? 504 : 502, {
      error: isTimeout ? "upstream_timeout" : "upstream_unreachable",
      detail: isTimeout
        ? "Hermes-Server hat nicht rechtzeitig geantwortet."
        : "Hermes-Server ist aktuell nicht erreichbar.",
    });
    return true;
  } finally {
    clearTimeout(timeout);
  }
}
