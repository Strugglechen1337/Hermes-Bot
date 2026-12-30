import { cleanId, extractDeliveryOutcomes, extractHandoffs, parseDeliveryAck } from "./botHandoff";
import { storedSubmissionIds } from "./liveTurn";
import { isSilentReply } from "./routineHandover";
import type {
  HermesAuthUser,
  HermesChatMessage,
  HermesCronJob,
  HermesCronRun,
  HermesFallbackProvider,
  HermesMcpCatalogEntry,
  HermesMcpServer,
  HermesMessagingPlatform,
  HermesModelOptionProvider,
  HermesModelOptionsResponse,
  HermesProfile,
  HermesSessionSearchHit,
  HermesSessionSummary,
  HermesStatusResponse,
} from "../../shared/types";

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers || {}),
    },
    ...init,
  });

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const errObj = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
    const detail =
      (typeof errObj.detail === "string" && errObj.detail) ||
      (typeof errObj.message === "string" && errObj.message) ||
      (typeof errObj.error === "string" && errObj.error) ||
      `HTTP ${res.status}`;
    const code = typeof errObj.error === "string" ? errObj.error : undefined;
    throw new ApiError(detail, res.status, code);
  }

  return parsed as T;
}

export interface PocketPageSummary {
  id: string;
  title: string;
  summary: string;
  bot: string;
  createdAt: number;
}

export async function fetchPocketPages(): Promise<PocketPageSummary[]> {
  const data = await requestJson<{ pages?: PocketPageSummary[] }>("/api/pocket/pages");
  return Array.isArray(data?.pages) ? data.pages : [];
}

export async function fetchStatus(): Promise<HermesStatusResponse> {
  return requestJson<HermesStatusResponse>("/api/status");
}

export async function fetchCurrentUser(): Promise<HermesAuthUser | null> {
  try {
    return await requestJson<HermesAuthUser>("/api/auth/me");
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      return null;
    }
    throw err;
  }
}

export async function passwordLogin(
  username: string,
  password: string,
  provider = "basic"
): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/auth/password-login", {
    method: "POST",
    body: JSON.stringify({ provider, username, password, next: "" }),
  });
}

export async function logout(): Promise<void> {
  await requestJson<{ ok: boolean }>("/auth/logout", { method: "POST" });
}

export async function fetchProfiles(): Promise<HermesProfile[]> {
  const data = await requestJson<{ profiles?: HermesProfile[] } | HermesProfile[]>("/api/profiles");
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.profiles) ? data.profiles : [];
}

export async function createProfile(payload: {
  name: string;
  description?: string;
  soul?: string;
  model?: string;
  provider?: string;
  mirror_credentials?: boolean;
  share_auth?: boolean;
}): Promise<{ ok: boolean; name: string }> {
  return requestJson<{ ok: boolean; name: string }>("/api/profiles", {
    method: "POST",
    body: JSON.stringify({
      mirror_credentials: true,
      share_auth: true,
      ...payload,
    }),
  });
}

export async function deleteProfile(name: string): Promise<void> {
  await requestJson(`/api/profiles/${encodeURIComponent(name)}`, {
    method: "DELETE",
  });
}

export async function fetchProfileSoul(name: string): Promise<string> {
  const data = await requestJson<{ soul?: string; content?: string }>(
    `/api/profiles/${encodeURIComponent(name)}/soul`
  );
  return data?.soul ?? data?.content ?? "";
}

export async function updateProfileSoul(name: string, soul: string): Promise<void> {
  await requestJson(`/api/profiles/${encodeURIComponent(name)}/soul`, {
    method: "PUT",
    body: JSON.stringify({ content: soul, soul }),
  });
}

export async function updateProfileDescription(name: string, description: string): Promise<void> {
  await requestJson(`/api/profiles/${encodeURIComponent(name)}/description`, {
    method: "PUT",
    body: JSON.stringify({ description }),
  });
}

function mergeProviderCatalogs(
  profileProviders: HermesModelOptionProvider[],
  defaultProviders: HermesModelOptionProvider[]
): HermesModelOptionProvider[] {
  if (defaultProviders.length === 0) return profileProviders;
  if (profileProviders.length === 0) return defaultProviders;
  const defBySlug = new Map(defaultProviders.map((p) => [p.slug.toLowerCase(), p]));
  const seen = new Set<string>();
  const merged: HermesModelOptionProvider[] = profileProviders.map((prof) => {
    const key = prof.slug.toLowerCase();
    seen.add(key);
    const def = defBySlug.get(key);
    if (!def) return prof;
    const featured = Array.from(
      new Set([...(def.featured_models || []), ...(prof.featured_models || [])].filter(Boolean))
    );
    const models = Array.from(
      new Set([...(def.models || []), ...(prof.models || [])].filter(Boolean))
    );
    return {
      ...prof,
      featured_models: featured,
      models,
    };
  });
  for (const def of defaultProviders) {
    const key = def.slug.toLowerCase();
    if (!seen.has(key)) {
      merged.push({ ...def, is_current: false });
    }
  }
  return merged;
}

export async function fetchModelOptions(
  profile?: string,
  refresh = false
): Promise<HermesModelOptionsResponse> {
  const buildUrl = (prof?: string) => {
    const params = new URLSearchParams();
    if (prof) params.set("profile", prof);
    if (refresh) params.set("refresh", "true");
    const query = params.toString() ? `?${params.toString()}` : "";
    return `/api/model/options${query}`;
  };
  if (!profile || profile === "default") {
    return requestJson<HermesModelOptionsResponse>(buildUrl(profile));
  }
  // Sub-profiles can hold an older cached model catalog than `default` (e.g. gpt-6-sol vs gpt-6.2-astra).
  // Merge the live `default` catalog in parallel so `/model` and the account view always show the exact same models.
  const [profRes, defRes] = await Promise.all([
    requestJson<HermesModelOptionsResponse>(buildUrl(profile)),
    requestJson<HermesModelOptionsResponse>(buildUrl()).catch(() => null),
  ]);
  if (!defRes?.providers?.length) return profRes;
  return {
    ...profRes,
    providers: mergeProviderCatalogs(profRes.providers || [], defRes.providers),
  };
}

export async function updateProfileModel(
  profileName: string,
  provider: string,
  model: string
): Promise<{ ok: boolean; provider: string; model: string }> {
  return requestJson<{ ok: boolean; provider: string; model: string }>(
    `/api/profiles/${encodeURIComponent(profileName)}/model`,
    {
      method: "PUT",
      body: JSON.stringify({ provider, model }),
    }
  );
}

export async function fetchProfileFallback(
  profileName?: string
): Promise<HermesFallbackProvider[]> {
  const params = new URLSearchParams();
  if (profileName) params.set("profile", profileName);
  const query = params.toString() ? `?${params.toString()}` : "";
  const data = await requestJson<{
    ok: boolean;
    fallback_providers?: HermesFallbackProvider[];
  }>(`/api/pocket/fallback${query}`);
  return Array.isArray(data?.fallback_providers) ? data.fallback_providers : [];
}

export async function updateProfileFallback(
  profileName: string,
  fallbackProviders: HermesFallbackProvider[]
): Promise<HermesFallbackProvider[]> {
  const params = new URLSearchParams({ profile: profileName });
  const data = await requestJson<{
    ok: boolean;
    fallback_providers?: HermesFallbackProvider[];
  }>(`/api/pocket/fallback?${params.toString()}`, {
    method: "PUT",
    body: JSON.stringify({ fallback_providers: fallbackProviders }),
  });
  return Array.isArray(data?.fallback_providers) ? data.fallback_providers : [];
}

export async function saveProfileSecret(
  profileName: string,
  key: string,
  value: string,
  /** Also give it to the other public bots, so none of them has to ask again. */
  shared = false
): Promise<{
  ok: boolean;
  key: string;
  envPathHint?: string;
  passthroughRegistered?: boolean;
  sharedWith?: string[];
  shareFailed?: string[];
}> {
  const params = new URLSearchParams({ profile: profileName });
  return requestJson<{
    ok: boolean;
    key: string;
    envPathHint?: string;
    passthroughRegistered?: boolean;
    sharedWith?: string[];
    shareFailed?: string[];
  }>(`/api/pocket/secret?${params.toString()}`, {
    method: "PUT",
    body: JSON.stringify({ profile: profileName, key, value, shared }),
  });
}

/** Whether the bots can look into the user's 1Password. */
export async function fetchOnePasswordReady(): Promise<boolean> {
  return (await requestJson<{ ready?: boolean }>("/api/pocket/onepassword")).ready === true;
}

export async function updateProfilePrivacy(
  profileName: string,
  isPrivate: boolean
): Promise<{ ok: boolean; profile: string; private: boolean }> {
  const params = new URLSearchParams({ profile: profileName });
  return requestJson<{ ok: boolean; profile: string; private: boolean }>(
    `/api/pocket/privacy?${params.toString()}`,
    {
      method: "PUT",
      body: JSON.stringify({ profile: profileName, private: isPrivate }),
    }
  );
}

export async function searchSessions(
  query: string,
  profile?: string,
  limit = 8
): Promise<HermesSessionSearchHit[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const params = new URLSearchParams({ q: trimmed, limit: String(limit) });
  if (profile) params.set("profile", profile);
  const data = await requestJson<{ results?: HermesSessionSearchHit[] }>(
    `/api/sessions/search?${params.toString()}`
  );
  const rows = Array.isArray(data?.results) ? data.results : [];
  return rows
    .map((r) => ({
      ...r,
      id: r.id || r.session_id || "",
      session_id: r.session_id || r.id || "",
      profile: r.profile || profile || "default",
    }))
    .filter((r) => Boolean(r.session_id));
}

/**
 * Sessions that are not a conversation with the user. A bot with many routines (e.g. one cron run
 * every few minutes) would otherwise fill the newest-N list and hide its real chat history.
 */
export const BACKGROUND_SESSION_SOURCES = ["cron", "subagent", "oneshot", "bot_room", "telegram", "discord", "slack"];

/**
 * A bot's turn in a group room runs in its own session ("bot_room"); it belongs to the group, not to the
 * bot's chat. Recognised from the messages alone: the first prompt starts with `[Discussion: "<room>"]`.
 */
export function looksLikeGroupRoomMessages(messages: { role?: string; content?: unknown }[]): boolean {
  const firstUser = messages.find((m) => m.role === "user" && typeof m.content === "string");
  return typeof firstUser?.content === "string" && /^\s*\[Discussion:/i.test(firstUser.content);
}

export async function fetchSessions(
  profile?: string,
  limit = 40,
  opts: { excludeBackground?: boolean } = {}
): Promise<HermesSessionSummary[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (profile) params.set("profile", profile);
  if (opts.excludeBackground) {
    params.set("exclude_sources", BACKGROUND_SESSION_SOURCES.join(","));
    params.set("order", "recent");
  }
  const data = await requestJson<
    { sessions?: HermesSessionSummary[]; items?: HermesSessionSummary[] } | HermesSessionSummary[]
  >(`/api/sessions?${params.toString()}`);

  const rawList = Array.isArray(data)
    ? data
    : Array.isArray(data?.sessions)
      ? data.sessions
      : Array.isArray(data?.items)
        ? data.items
        : [];

  return rawList.map((s) => ({
    ...s,
    id: s.id || s.session_id || "",
  })).filter((s) => Boolean(s.id));
}

function extractMessageContent(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) {
    return raw
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object") {
          const obj = part as Record<string, unknown>;
          if (typeof obj.text === "string") return obj.text;
          if (typeof obj.content === "string") return obj.content;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.text === "string") return obj.text;
    if (typeof obj.content === "string") return obj.content;
  }
  return "";
}

export function normalizeMessages(rawList: unknown[]): HermesChatMessage[] {
  const result: HermesChatMessage[] = [];
  // The user turn an upcoming answer belongs to (none after a hidden turn).
  let turn: HermesChatMessage | null = null;
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const roleRaw = String(obj.role || "assistant").toLowerCase();
    const content = extractMessageContent(obj.content ?? obj.text ?? "");
    const deliveryOutcomes = extractDeliveryOutcomes(content);
    const id = (obj.id as string | number | undefined) ?? (obj.row_id as number | undefined) ?? `m-${i}`;
    if (obj.display_kind === "hidden") {
      // Hermes hides a `[SILENT]` answer; the turn must still count as answered, or a routine's raw
      // result shows up as soon as the next turn follows.
      if (roleRaw === "user") turn = null;
      else if (turn && roleRaw === "assistant" && isSilentReply(content)) turn.answered_silently = true;
      // A hidden teammate wake-up still settles a hand-off card: keep only its ids, as a tool row
      // (never rendered, never counted as unread).
      if (deliveryOutcomes.length) {
        result.push({ id, row_id: typeof obj.row_id === "number" ? obj.row_id : undefined, role: "tool", content: "", delivery_outcomes: deliveryOutcomes });
      }
      continue;
    }
    const role: HermesChatMessage["role"] =
      roleRaw === "user" || roleRaw === "assistant" || roleRaw === "system" || roleRaw === "tool"
        ? roleRaw
        : "assistant";
    const reasoning = typeof obj.reasoning === "string" ? obj.reasoning : null;
    const handoffs = role === "assistant" ? extractHandoffs(obj.tool_calls) : [];
    const toolCallId = role === "tool" ? cleanId(obj.tool_call_id) : undefined;
    const deliveryAck =
      toolCallId && (obj.tool_name === "message_agent" || obj.name === "message_agent")
        ? parseDeliveryAck(content)
        : null;
    if (!content.trim() && !reasoning && handoffs.length === 0 && (role === "tool" || role === "assistant")) continue;
    const submissionIds = role === "user" ? storedSubmissionIds(obj.display_metadata) : [];
    result.push({
      id,
      row_id: typeof obj.row_id === "number" ? obj.row_id : undefined,
      role,
      ...(toolCallId ? { tool_call_id: toolCallId } : {}),
      ...(deliveryAck ? { delivery_ack: deliveryAck } : {}),
      ...(deliveryOutcomes.length ? { delivery_outcomes: deliveryOutcomes } : {}),
      content,
      reasoning,
      tool_name: typeof obj.tool_name === "string" ? obj.tool_name : typeof obj.name === "string" ? obj.name : null,
      timestamp: (obj.timestamp ?? obj.created_at ?? null) as string | number | null,
      display_kind: typeof obj.display_kind === "string" ? obj.display_kind : null,
      ...(submissionIds.length ? { submission_ids: submissionIds } : {}),
      ...(handoffs.length ? { handoffs } : {}),
    });
    if (role === "user") turn = result[result.length - 1];
  }
  return result;
}

export async function fetchSessionMessages(
  sessionId: string,
  profile?: string,
  limit = 180
): Promise<HermesChatMessage[]> {
  const params = new URLSearchParams({
    order: "latest",
    limit: String(limit),
    include_compacted: "true",
  });
  if (profile) params.set("profile", profile);
  const query = `?${params.toString()}`;
  const data = await requestJson<{ messages?: unknown[] } | unknown[]>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messages${query}`
  );
  const list = Array.isArray(data) ? data : Array.isArray(data?.messages) ? data.messages : [];
  return normalizeMessages(list);
}

/**
 * A page further back in a chat: `offset` messages counted from the newest are skipped, the next `limit`
 * come oldest first. `returned` is the raw count, so a short page means the start of the chat was reached.
 */
export async function fetchOlderMessages(
  sessionId: string,
  profile: string,
  offset: number,
  limit = 200
): Promise<{ messages: HermesChatMessage[]; returned: number }> {
  const params = new URLSearchParams({
    profile,
    order: "latest",
    offset: String(offset),
    limit: String(limit),
    include_compacted: "true",
  });
  const data = await requestJson<{ messages?: unknown[] }>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messages?${params.toString()}`
  );
  const list = Array.isArray(data?.messages) ? data.messages : [];
  return { messages: normalizeMessages(list), returned: list.length };
}

export async function renameSession(
  sessionId: string,
  title: string,
  profile?: string
): Promise<void> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}${query}`, {
    method: "PATCH",
    body: JSON.stringify({ title, ...(profile ? { profile } : {}) }),
  });
}

export async function deleteSession(sessionId: string, profile?: string): Promise<void> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}${query}`, {
    method: "DELETE",
  });
}

export async function uploadChatFile(
  file: File,
  profile?: string
): Promise<{
  ok: boolean;
  path: string;
  size: number;
  staged_upload?: Record<string, unknown>;
}> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";

  const form = new FormData();
  form.append("file", file, file.name);

  const res = await fetch(`/api/chat/file-upload${query}`, {
    method: "POST",
    credentials: "same-origin",
    body: form,
  });

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  if (!res.ok) {
    const errObj = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
    const detail =
      (typeof errObj.detail === "string" && errObj.detail) ||
      (typeof errObj.message === "string" && errObj.message) ||
      `Upload fehlgeschlagen (HTTP ${res.status})`;
    throw new ApiError(detail, res.status);
  }
  return parsed as {
    ok: boolean;
    path: string;
    size: number;
    staged_upload?: Record<string, unknown>;
  };
}

/**
 * Scales large camera/iPhone images cleanly to max 1600px JPEG data URL so they
 * transfer fast over Tailscale and work reliably with Hermes image.attach_bytes.
 */
export async function prepareChatImageDataUrl(file: File, maxDim = 1600): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Bild „${file.name}“ konnte nicht gelesen werden.`));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH, 1));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas nicht verfügbar.");
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", 0.86);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

// ── Routines (Cron) ───────────────────────────────────────────────────────────

export async function fetchCronJobs(profile = "all"): Promise<HermesCronJob[]> {
  const params = new URLSearchParams({ profile });
  const data = await requestJson<{ jobs?: HermesCronJob[] } | HermesCronJob[]>(
    `/api/cron/jobs?${params.toString()}`
  );
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.jobs) ? data.jobs : [];
}

export async function fetchCronJobRuns(
  jobId: string,
  profile?: string,
  limit = 15
): Promise<HermesCronRun[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (profile) params.set("profile", profile);
  const data = await requestJson<{ runs?: HermesCronRun[] } | HermesCronRun[]>(
    `/api/cron/jobs/${encodeURIComponent(jobId)}/runs?${params.toString()}`
  );
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.runs) ? data.runs : [];
}

export async function pauseCronJob(jobId: string, profile?: string): Promise<void> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  await requestJson(`/api/cron/jobs/${encodeURIComponent(jobId)}/pause${query}`, {
    method: "POST",
  });
}

export async function resumeCronJob(jobId: string, profile?: string): Promise<void> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  await requestJson(`/api/cron/jobs/${encodeURIComponent(jobId)}/resume${query}`, {
    method: "POST",
  });
}

export async function triggerCronJob(jobId: string, profile?: string): Promise<void> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  await requestJson(`/api/cron/jobs/${encodeURIComponent(jobId)}/trigger${query}`, {
    method: "POST",
  });
}

export interface CreateCronJobInput {
  name: string;
  prompt: string;
  schedule: string;
  deliver?: string;
  paused?: boolean;
  model?: string | null;
  provider?: string | null;
}

export async function createCronJob(
  input: CreateCronJobInput,
  profile?: string
): Promise<HermesCronJob> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  return requestJson<HermesCronJob>(`/api/cron/jobs${query}`, {
    method: "POST",
    body: JSON.stringify({
      name: input.name.trim(),
      prompt: input.prompt.trim(),
      schedule: input.schedule.trim(),
      deliver: input.deliver || "origin",
      paused: input.paused ?? true,
      ...(input.model ? { model: input.model, provider: input.provider || "openai-codex" } : {}),
    }),
  });
}

export async function updateCronJob(
  jobId: string,
  updates: Record<string, unknown>,
  profile?: string
): Promise<HermesCronJob> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  return requestJson<HermesCronJob>(`/api/cron/jobs/${encodeURIComponent(jobId)}${query}`, {
    method: "PUT",
    body: JSON.stringify({ updates }),
  });
}

// ── Email / Messaging Platforms ───────────────────────────────────────────────

export async function fetchMessagingPlatforms(
  profile?: string
): Promise<HermesMessagingPlatform[]> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  const data = await requestJson<
    { platforms?: HermesMessagingPlatform[] } | HermesMessagingPlatform[]
  >(`/api/messaging/platforms${query}`);
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.platforms) ? data.platforms : [];
}

export async function updateMessagingPlatform(
  platformId: string,
  payload: { enabled?: boolean; env?: Record<string, string | null> },
  profile?: string
): Promise<unknown> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  return requestJson(
    `/api/messaging/platforms/${encodeURIComponent(platformId)}${query}`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    }
  );
}

export async function testMessagingPlatform(
  platformId: string,
  profile?: string
): Promise<{ ok?: boolean; message?: string; detail?: string; error?: string }> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  return requestJson(
    `/api/messaging/platforms/${encodeURIComponent(platformId)}/test${query}`,
    {
      method: "POST",
    }
  );
}

// ── MCP Servers & Catalog (Hermes Connectors) ─────────────────────────────────

export async function fetchMcpServers(profile?: string): Promise<HermesMcpServer[]> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  const data = await requestJson<{ servers?: HermesMcpServer[] } | HermesMcpServer[]>(
    `/api/mcp/servers${query}`
  );
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.servers) ? data.servers : [];
}

export async function fetchMcpCatalog(profile?: string): Promise<HermesMcpCatalogEntry[]> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  const data = await requestJson<{ entries?: HermesMcpCatalogEntry[] }>(
    `/api/mcp/catalog${query}`
  );
  return Array.isArray(data?.entries) ? data.entries : [];
}

export async function toggleMcpServer(
  name: string,
  enabled: boolean,
  profile?: string
): Promise<unknown> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  return requestJson(
    `/api/mcp/servers/${encodeURIComponent(name)}/enabled${query}`,
    {
      method: "PUT",
      body: JSON.stringify({ enabled }),
    }
  );
}

export async function testMcpServer(
  name: string,
  profile?: string
): Promise<{ ok?: boolean; status?: string; tool_count?: number; error?: string; detail?: string }> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  return requestJson(
    `/api/mcp/servers/${encodeURIComponent(name)}/test${query}`,
    {
      method: "POST",
    }
  );
}

export interface McpOAuthFlowSnapshot {
  flow_id?: string;
  server_name?: string;
  status?: string;
  authorization_url?: string;
  auth_url?: string;
  authorize_url?: string;
  url?: string;
  redirect_uri?: string;
  error?: string;
  message?: string;
  tools?: unknown[];
}

export async function startMcpServerAuth(
  name: string,
  profile?: string
): Promise<McpOAuthFlowSnapshot> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  return requestJson(
    `/api/mcp/servers/${encodeURIComponent(name)}/auth${query}`,
    {
      method: "POST",
    }
  );
}

export async function pollMcpOAuthFlow(flowId: string): Promise<McpOAuthFlowSnapshot> {
  return requestJson(`/api/mcp/oauth/flows/${encodeURIComponent(flowId)}`);
}

export async function cancelMcpOAuthFlow(flowId: string): Promise<void> {
  await requestJson(`/api/mcp/oauth/flows/${encodeURIComponent(flowId)}`, {
    method: "DELETE",
  });
}

export async function installMcpCatalogEntry(
  name: string,
  profile?: string
): Promise<unknown> {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  return requestJson(`/api/mcp/catalog/install${query}`, {
    method: "POST",
    body: JSON.stringify({ name, enable: true }),
  });
}

export interface ApprovalRuleDto {
  id: string;
  match: string;
  action: "allow" | "ask";
  profile?: string;
}

export interface QuickPromptItem {
  label: string;
  prompt: string;
}

export interface ServerUiPreferences {
  hiddenProfiles: string[];
  approvalRules: ApprovalRuleDto[];
  vaultPinHash: string | null;
  quickPrompts: Record<string, QuickPromptItem[]>;
  hidePushPreview: boolean;
  pagesMonthlyCleanup: boolean;
  chatThemes: { id: string; name: string }[];
  activeChatTheme: string | null;
  updatedAt: number;
}

export async function fetchServerUiPreferences(): Promise<ServerUiPreferences> {
  const data = await requestJson<Partial<ServerUiPreferences>>("/api/pocket/preferences");
  return {
    hiddenProfiles: Array.isArray(data.hiddenProfiles) ? data.hiddenProfiles : [],
    approvalRules: Array.isArray(data.approvalRules) ? data.approvalRules : [],
    vaultPinHash: typeof data.vaultPinHash === "string" ? data.vaultPinHash : null,
    quickPrompts:
      data.quickPrompts && typeof data.quickPrompts === "object" ? data.quickPrompts : {},
    hidePushPreview: data.hidePushPreview === true,
    pagesMonthlyCleanup: data.pagesMonthlyCleanup !== false,
    chatThemes: Array.isArray(data.chatThemes) ? (data.chatThemes as { id: string; name: string }[]) : [],
    activeChatTheme: typeof data.activeChatTheme === "string" ? data.activeChatTheme : null,
    updatedAt: typeof data.updatedAt === "number" ? data.updatedAt : 0,
  };
}

/**
 * `basedOn`: the `updatedAt` a list was built on. If something was saved since, the server refuses with
 * `preferences_changed`. Lists shared by all devices go through `sharedPrefs.ts`, which handles that.
 */
export async function updateServerUiPreferences(
  patch: Partial<Pick<ServerUiPreferences, "hiddenProfiles" | "vaultPinHash" | "quickPrompts" | "approvalRules" | "hidePushPreview" | "pagesMonthlyCleanup" | "chatThemes" | "activeChatTheme">>,
  basedOn?: number
): Promise<ServerUiPreferences> {
  const data = await requestJson<Partial<ServerUiPreferences>>("/api/pocket/preferences", {
    method: "PUT",
    body: JSON.stringify({ ...patch, basedOn }),
  });
  return {
    hiddenProfiles: Array.isArray(data.hiddenProfiles) ? data.hiddenProfiles : [],
    approvalRules: Array.isArray(data.approvalRules) ? data.approvalRules : [],
    vaultPinHash: typeof data.vaultPinHash === "string" ? data.vaultPinHash : null,
    quickPrompts:
      data.quickPrompts && typeof data.quickPrompts === "object" ? data.quickPrompts : {},
    hidePushPreview: data.hidePushPreview === true,
    pagesMonthlyCleanup: data.pagesMonthlyCleanup !== false,
    chatThemes: Array.isArray(data.chatThemes) ? (data.chatThemes as { id: string; name: string }[]) : [],
    activeChatTheme: typeof data.activeChatTheme === "string" ? data.activeChatTheme : null,
    updatedAt: typeof data.updatedAt === "number" ? data.updatedAt : 0,
  };
}

export interface ChecklistItemDto {
  text: string;
  checked: boolean;
}

export interface StoredChecklistDto {
  id: string;
  title: string;
  items: ChecklistItemDto[];
  updatedAt: number;
}

export async function fetchChecklist(id: string): Promise<StoredChecklistDto | null> {
  try {
    const data = await requestJson<{ checklist?: StoredChecklistDto }>(
      `/api/pocket/checklists/${encodeURIComponent(id)}`
    );
    return data.checklist || null;
  } catch {
    return null;
  }
}

export async function saveChecklist(
  id: string,
  title: string,
  items: ChecklistItemDto[]
): Promise<StoredChecklistDto> {
  const data = await requestJson<{ checklist: StoredChecklistDto }>(
    `/api/pocket/checklists/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      body: JSON.stringify({ title, items }),
    }
  );
  return data.checklist;
}

export async function fetchShortcutConfig(): Promise<{ token: string; endpoint: string; bots: string[] }> {
  const data = await requestJson<{ token: string; endpoint: string; bots?: string[] }>(
    "/api/pocket/shortcut/config"
  );
  return { token: data.token, endpoint: data.endpoint, bots: data.bots ?? [] };
}

export async function rotateShortcutTokenApi(): Promise<{ token: string }> {
  const data = await requestJson<{ token: string }>("/api/pocket/shortcut/rotate", {
    method: "POST",
  });
  return { token: data.token };
}

export interface AppUpdateStatus {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string;
  releaseNotes: string;
  updateCommand: string;
}

export async function fetchAppUpdateStatus(force = false): Promise<AppUpdateStatus> {
  return requestJson<AppUpdateStatus>(`/api/pocket/update-check${force ? "?force=1" : ""}`);
}

export interface BrowserDesktopInfo {
  available: boolean;
  id?: string;
  /** App-relative path of the proxied live desktop, e.g. `/desk/9223/`. */
  path?: string;
  label?: string;
  online?: boolean;
  tabs?: number;
  /** The page the bot is looking at right now (host and title only). */
  page?: { host: string; title: string } | null;
  recording?: boolean;
}

/** Live browser desktop this bot is attached to (null when it has none). */
export async function fetchBrowserDesktop(profile: string): Promise<BrowserDesktopInfo> {
  return requestJson<BrowserDesktopInfo>(
    `/api/pocket/browser-desktop?profile=${encodeURIComponent(profile)}`
  );
}

/** Which of the given bots have a live browser (no status check, so one cheap request for all). */
export async function fetchBotsWithBrowser(profiles: string[]): Promise<string[]> {
  const data = await requestJson<{ bots?: string[] }>(
    `/api/pocket/browser-desktop?bots=${encodeURIComponent(profiles.join(","))}`
  );
  return Array.isArray(data.bots) ? data.bots : [];
}

/** Types text into the focused field of the page shown in the bot's live browser. */
export async function insertBrowserText(id: string, text: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/api/pocket/browser-desktop/text", {
    method: "POST",
    body: JSON.stringify({ id, text }),
  });
}

/** Scrolls the page shown in the bot's live browser by about one screen. */
export async function scrollBrowser(id: string, direction: "up" | "down"): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/api/pocket/browser-desktop/scroll", {
    method: "POST",
    body: JSON.stringify({ id, direction }),
  });
}

/** Starts or stops recording the user's actions in the bot's live browser ("Teach a task"). */
export async function recordBrowser(
  id: string,
  action: "start" | "stop"
): Promise<{ ok: boolean; count?: number; steps?: string }> {
  return requestJson<{ ok: boolean; count?: number; steps?: string }>("/api/pocket/browser-desktop/record", {
    method: "POST",
    body: JSON.stringify({ id, action }),
  });
}

export async function savePocketSecret(
  key: string,
  value: string,
  profile?: string
): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/api/pocket/secret", {
    method: "PUT",
    body: JSON.stringify({ key, value, ...(profile ? { profile } : {}) }),
  });
}

export async function transcribeAudioBlob(
  blob: Blob,
  profile?: string
): Promise<{ transcript: string; provider?: string }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Audio konnte nicht gelesen werden."));
    reader.readAsDataURL(blob);
  });
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const query = params.toString() ? `?${params.toString()}` : "";
  const res = await requestJson<{ ok?: boolean; transcript?: string; provider?: string }>(
    `/api/pocket/transcribe${query}`,
    {
      method: "POST",
      body: JSON.stringify({
        data_url: dataUrl,
        mime_type: blob.type || "audio/mp4",
        language: "de",
      }),
    }
  );
  return {
    transcript: typeof res.transcript === "string" ? res.transcript.trim() : "",
    provider: res.provider,
  };
}

export async function fetchSessionReactions(
  sessionId: string
): Promise<Record<string, string[]>> {
  try {
    const res = await requestJson<{ reactions?: Record<string, string[]> }>(
      `/api/pocket/reactions/${encodeURIComponent(sessionId)}`
    );
    return res.reactions || {};
  } catch {
    return {};
  }
}

export async function toggleSessionReaction(
  sessionId: string,
  msgKey: string,
  emoji: string
): Promise<Record<string, string[]>> {
  const res = await requestJson<{ reactions?: Record<string, string[]> }>(
    `/api/pocket/reactions/${encodeURIComponent(sessionId)}`,
    {
      method: "PUT",
      body: JSON.stringify({ msgKey, emoji }),
    }
  );
  return res.reactions || {};
}

export interface ProfileMediaGalleryItem {
  path: string;
  filename: string;
  kind: "image" | "audio" | "video" | "file";
  mime: string;
  size: number;
  mtimeMs: number;
  src: string;
  downloadUrl: string;
}

export async function fetchProfileMediaGallery(
  profileName: string
): Promise<ProfileMediaGalleryItem[]> {
  const data = await requestJson<{ items?: ProfileMediaGalleryItem[] }>(
    `/api/pocket/media/list?profile=${encodeURIComponent(profileName)}`
  );
  return Array.isArray(data.items) ? data.items : [];
}

export interface SharedFileEntry {
  name: string;
  path: string;
  type: "file" | "dir";
  size: number;
  modified: number;
}

export async function fetchSharedFiles(folder: string): Promise<SharedFileEntry[]> {
  const data = await requestJson<{ entries?: SharedFileEntry[] }>(
    `/api/pocket/files?path=${encodeURIComponent(folder)}`
  );
  return Array.isArray(data.entries) ? data.entries : [];
}

export function sharedFileUrl(filePath: string): string {
  return `/api/pocket/files?path=${encodeURIComponent(filePath)}`;
}

export async function uploadSharedFile(filePath: string, file: Blob): Promise<void> {
  const res = await fetch(sharedFileUrl(filePath), {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": "application/octet-stream" },
    body: file,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { detail?: string };
    throw new Error(body.detail || `HTTP ${res.status}`);
  }
}

export async function sharedFilesAction(action: "mkdir" | "delete", filePath: string): Promise<void> {
  await requestJson<{ ok: boolean }>("/api/pocket/files", {
    method: "POST",
    body: JSON.stringify({ action, path: filePath }),
  });
}

export type WorkKind = "user" | "bot" | "routine";
export type BotActivityMap = Record<
  string,
  { working: boolean; lastMs: number | null; kind?: WorkKind; from?: string; routine?: string }
>;

/** Which of these bots is working right now (yes/no only, private bots are never reported). */
export async function fetchBotActivity(profiles: string[]): Promise<BotActivityMap> {
  if (profiles.length === 0) return {};
  const data = await requestJson<{ bots?: BotActivityMap }>(
    `/api/pocket/bot-activity?bots=${encodeURIComponent(profiles.join(","))}`
  );
  return data.bots && typeof data.bots === "object" ? data.bots : {};
}

/** The stored main chat of a bot ("Bot Chat" / "Privater Chat"), read straight from the store. */
export async function fetchBotChatId(profile: string, title: string): Promise<string | null> {
  const data = await requestJson<{ sessionId?: string | null }>(
    `/api/pocket/bot-chat?profile=${encodeURIComponent(profile)}&title=${encodeURIComponent(title)}`
  );
  return typeof data.sessionId === "string" && data.sessionId ? data.sessionId : null;
}

/** The main chat of several bots in one request (see fetchBotChatSummary); a bot without one maps to null. */
export async function fetchBotChatSummaries(
  bots: { name: string; isPrivate: boolean }[]
): Promise<Record<string, HermesSessionSummary | null>> {
  const params = new URLSearchParams({
    bots: bots.map((b) => b.name).join(","),
    private: bots.filter((b) => b.isPrivate).map((b) => b.name).join(","),
  });
  const data = await requestJson<{
    chats?: Record<string, { sessionId?: string; info?: { title?: string; lastActive?: number; messageCount?: number; preview?: string } } | null>;
  }>(`/api/pocket/bot-chat?${params.toString()}`);
  const out: Record<string, HermesSessionSummary | null> = {};
  for (const b of bots) {
    const c = data.chats?.[b.name];
    out[b.name] =
      c?.sessionId && c.info
        ? ({
            id: c.sessionId,
            title: c.info.title || (b.isPrivate ? "Privater Chat" : "Bot Chat"),
            source: "local",
            last_active: c.info.lastActive,
            message_count: c.info.messageCount,
            preview: c.info.preview || null,
          } as HermesSessionSummary)
        : null;
  }
  return out;
}

/**
 * The end of a chat (its newest `limit` messages plus the first user message) for the unread check, read by the
 * server straight from the store: a few KB instead of the whole history. Falls back to the full history when
 * the store cannot answer.
 */
export async function fetchChatTail(profile: string, sessionId: string, limit = 12): Promise<HermesChatMessage[]> {
  try {
    const data = await requestJson<{ messages?: unknown[] }>(
      `/api/pocket/bot-chat?profile=${encodeURIComponent(profile)}&session=${encodeURIComponent(sessionId)}&tail=${limit}`
    );
    if (Array.isArray(data.messages) && data.messages.length > 0) return normalizeMessages(data.messages);
  } catch {
    // fall back below
  }
  return fetchSessionMessages(sessionId, profile);
}

/**
 * A short stamp of one chat ("<newest message time>:<message count>"), or null when the store has no answer.
 * An open chat compares it with the last one before downloading the whole history again.
 */
export async function fetchChatStamp(profile: string, sessionId: string): Promise<string | null> {
  const data = await requestJson<{ info?: { lastActive?: number; messageCount?: number } }>(
    `/api/pocket/bot-chat?profile=${encodeURIComponent(profile)}&session=${encodeURIComponent(sessionId)}`
  );
  if (!data.info) return null;
  return `${data.info.lastActive ?? 0}:${data.info.messageCount ?? 0}`;
}

/**
 * The bot's main chat as a session summary, read straight from the store. The session list can miss it:
 * Hermes does not always move a session's `last_active` forward, so an old chat can rank above it.
 */
export async function fetchBotChatSummary(profile: string, title: string): Promise<HermesSessionSummary | null> {
  const data = await requestJson<{
    sessionId?: string | null;
    info?: { title?: string; lastActive?: number; messageCount?: number; preview?: string };
  }>(
    `/api/pocket/bot-chat?profile=${encodeURIComponent(profile)}&title=${encodeURIComponent(title)}&info=1`
  );
  const id = typeof data.sessionId === "string" ? data.sessionId : "";
  if (!id || !data.info) return null;
  return {
    id,
    title: data.info.title || title,
    source: "local",
    last_active: data.info.lastActive,
    message_count: data.info.messageCount,
    preview: data.info.preview || null,
  } as HermesSessionSummary;
}

export interface SelfCheckItem {
  name: string;
  status: "ok" | "warn" | "fail";
  detail: string;
}

export async function fetchSelfCheck(): Promise<{ ok: boolean; checkedAt: number; checks: SelfCheckItem[] }> {
  return requestJson("/api/pocket/selfcheck");
}

export type BrowserKind = "none" | "research" | "shopping" | "own";

/** Which shared browser a bot uses, and whether the browsers are installed at all. */
export async function fetchBrowserAssignment(
  profile: string
): Promise<{ kind: BrowserKind; installed: boolean; private: boolean; own?: { available: boolean; label: string } | null }> {
  return requestJson(`/api/pocket/browser-assign?profile=${encodeURIComponent(profile)}`);
}

export async function assignBrowser(profile: string, kind: BrowserKind): Promise<{ kind: BrowserKind }> {
  return requestJson("/api/pocket/browser-assign", { method: "POST", body: JSON.stringify({ profile, kind }) });
}

// ── AI provider sign-in with an account (device-code OAuth through Hermes) ────

export interface OAuthProviderInfo {
  id: string;
  name: string;
  flow: string;
  disconnectable?: boolean;
  status?: { logged_in?: boolean; source_label?: string } | null;
}

export interface OAuthDeviceStart {
  session_id: string;
  user_code: string;
  verification_url: string;
  expires_in: number;
  poll_interval: number;
}

export async function fetchOAuthProviders(): Promise<OAuthProviderInfo[]> {
  const data = await requestJson<{ providers?: OAuthProviderInfo[] }>("/api/providers/oauth");
  return Array.isArray(data.providers) ? data.providers : [];
}

export async function startOAuthLogin(providerId: string): Promise<OAuthDeviceStart> {
  return requestJson<OAuthDeviceStart>(`/api/providers/oauth/${encodeURIComponent(providerId)}/start`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

/** Long-poll: answers when the login leaves "pending" (approved, expired, error, cancelled) or after `waitSeconds`. */
export async function pollOAuthLogin(
  providerId: string,
  sessionId: string,
  waitSeconds = 20
): Promise<{ status: string; error_message?: string | null }> {
  return requestJson(
    `/api/providers/oauth/${encodeURIComponent(providerId)}/poll/${encodeURIComponent(sessionId)}?wait=${waitSeconds}`
  );
}

export async function cancelOAuthSession(sessionId: string): Promise<void> {
  await requestJson(`/api/providers/oauth/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
}

export async function disconnectOAuthProvider(providerId: string): Promise<void> {
  await requestJson(`/api/providers/oauth/${encodeURIComponent(providerId)}`, { method: "DELETE" });
}

export interface BotStyleValue {
  tone: "standard" | "professionell" | "herzlich" | "verspielt" | "knapp" | "eigen";
  length: "kurz" | "normal" | "ausfuehrlich";
  emoji: "auto" | "keine" | "wenige" | "viele";
  custom: string;
}

export async function fetchBotStyle(profile: string): Promise<BotStyleValue> {
  const data = await requestJson<{ style: BotStyleValue }>(`/api/pocket/bot-style?profile=${encodeURIComponent(profile)}`);
  return data.style;
}

export async function saveBotStyle(profile: string, style: BotStyleValue): Promise<void> {
  await requestJson("/api/pocket/bot-style", { method: "POST", body: JSON.stringify({ profile, style }) });
}

export async function saveStyleForAllBots(style: BotStyleValue): Promise<{ changed: string[]; skipped: string[] }> {
  return requestJson("/api/pocket/bot-style", { method: "POST", body: JSON.stringify({ all: true, style }) });
}

// ── Backup, usage, shared-folder search ───────────────────────────────────────

export interface BackupStatusDto {
  at: number | null;
  file: string | null;
  bytes: number | null;
  ok: boolean;
  error?: string;
  count: number;
  entries?: number;
}

export async function fetchBackupStatus(): Promise<BackupStatusDto> {
  return requestJson<BackupStatusDto>("/api/pocket/backup");
}

export async function runBackupNow(): Promise<BackupStatusDto> {
  return requestJson<BackupStatusDto>("/api/pocket/backup", { method: "POST", body: JSON.stringify({}) });
}

export interface UsageRowDto {
  profile: string;
  label: string;
  sessions: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** of input + output: routine runs; the rest is chats and helpers */
  routineTokens?: number;
  private?: boolean;
}

export async function fetchUsage(days: number): Promise<UsageRowDto[]> {
  const data = await requestJson<{ rows?: UsageRowDto[] }>(`/api/pocket/usage?days=${days}`);
  return Array.isArray(data.rows) ? data.rows : [];
}

export interface SharedSearchHitDto extends SharedFileEntry {
  match: "name" | "text";
  snippet?: string;
}

export async function searchSharedFiles(query: string): Promise<SharedSearchHitDto[]> {
  const data = await requestJson<{ results?: SharedSearchHitDto[] }>(`/api/pocket/files?q=${encodeURIComponent(query)}`);
  return Array.isArray(data.results) ? data.results : [];
}

/** A shipment from a bot's package list (see server/insights.ts). */
export interface PackageEntryDto {
  bot: string;
  botLabel: string;
  shop: string;
  product: string;
  status: string;
  arrival: string | null;
  carrier: string | null;
  orderNumber: string | null;
  trackingNumber: string | null;
  delivered: boolean;
}

export async function fetchPackages(): Promise<{ packages: PackageEntryDto[]; updatedAt: number | null }> {
  const data = await requestJson<{ packages?: PackageEntryDto[]; updatedAt?: number | null }>("/api/pocket/packages");
  return { packages: Array.isArray(data.packages) ? data.packages : [], updatedAt: data.updatedAt ?? null };
}

export interface ApprovalDto {
  id: string;
  bot: string;
  title: string;
  detail: string;
  createdAt: number;
  status: "pending" | "approved" | "declined";
  decidedAt?: number;
}

export async function fetchApprovals(): Promise<ApprovalDto[]> {
  const data = await requestJson<{ approvals?: ApprovalDto[] }>("/api/pocket/approvals");
  return Array.isArray(data.approvals) ? data.approvals : [];
}

export async function fetchApprovalHistory(): Promise<ApprovalDto[]> {
  const data = await requestJson<{ history?: ApprovalDto[] }>("/api/pocket/approvals");
  return Array.isArray(data.history) ? data.history : [];
}

export async function decideApproval(id: string, decision: "approve" | "decline"): Promise<ApprovalDto> {
  const data = await requestJson<{ approval: ApprovalDto }>(`/api/pocket/approvals/${encodeURIComponent(id)}`, {
    method: "POST",
    body: JSON.stringify({ decision }),
  });
  return data.approval;
}

export interface AutoHandoverEventDto {
  at: number;
  bot: string;
  oldSessionId: string;
  messageCount: number;
  ok: boolean;
  error?: string;
}

export interface AutoHandoverStatusDto {
  enabled: boolean;
  hour: number;
  minMessages: number;
  idleMinutes: number;
  lastRunAt: number | null;
  history: AutoHandoverEventDto[];
}

export async function fetchAutoHandoverStatus(): Promise<AutoHandoverStatusDto> {
  return requestJson<AutoHandoverStatusDto>("/api/pocket/auto-handover");
}

export async function setAutoHandoverEnabled(enabled: boolean): Promise<AutoHandoverStatusDto> {
  return requestJson<AutoHandoverStatusDto>("/api/pocket/auto-handover", {
    method: "PATCH",
    body: JSON.stringify({ enabled }),
  });
}

export interface TodayRunDto {
  bot: string;
  botLabel: string;
  routine: string;
  at: number;
  outcome: "reported" | "silent" | "skipped" | "failed";
  tokens: number;
  preview: string;
}

export async function fetchToday(): Promise<{ runs: TodayRunDto[]; chatMessages: Record<string, number> }> {
  const data = await requestJson<{ runs?: TodayRunDto[]; chatMessages?: Record<string, number> }>("/api/pocket/today");
  return { runs: Array.isArray(data.runs) ? data.runs : [], chatMessages: data.chatMessages || {} };
}

export type FeedCategoryDto =
  | "weekend"
  | "local"
  | "calendar"
  | "mail"
  | "idea"
  | "deal"
  | "alert";

export interface FeedHighlightDto {
  badge?: string;
  title: string;
  subtitle?: string;
  tone?: "info" | "warn" | "accent";
}

export interface FeedItemDto {
  id: string;
  title: string;
  body: string;
  category: FeedCategoryDto;
  bot: string;
  imageUrl?: string;
  highlight?: FeedHighlightDto;
  actionLabel?: string;
  actionPrompt?: string;
  discussPrompt?: string;
  sourceUrl?: string;
  liked?: boolean;
  dismissed?: boolean;
  kept?: boolean;
  createdAt: number;
}

export interface FeedResponseDto {
  items: FeedItemDto[];
  preferences: string[];
  unreadCount: number;
  lastVisitedAt: number;
  refreshing: boolean;
  lastRefreshAt?: number;
  lastRefreshAdded?: number;
  lastRefreshError?: string | null;
}

export async function fetchFeed(): Promise<FeedResponseDto> {
  const data = await requestJson<Partial<FeedResponseDto>>("/api/pocket/feed");
  return {
    items: Array.isArray(data.items) ? data.items : [],
    preferences: Array.isArray(data.preferences) ? data.preferences : [],
    unreadCount: typeof data.unreadCount === "number" ? data.unreadCount : 0,
    lastVisitedAt: typeof data.lastVisitedAt === "number" ? data.lastVisitedAt : 0,
    refreshing: Boolean(data.refreshing),
    lastRefreshAt: typeof data.lastRefreshAt === "number" ? data.lastRefreshAt : 0,
    lastRefreshAdded: typeof data.lastRefreshAdded === "number" ? data.lastRefreshAdded : 0,
    lastRefreshError: typeof data.lastRefreshError === "string" ? data.lastRefreshError : null,
  };
}

export async function triggerFeedRefresh(): Promise<{ ok: boolean; refreshing: boolean }> {
  return requestJson<{ ok: boolean; refreshing: boolean }>("/api/pocket/feed/refresh", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

/** like = favourite, less = never again, keep = leave it in, none = undecided again, remove = away without a conclusion. */
export type FeedVerdictDto = "like" | "less" | "keep" | "none" | "remove";

const FEED_SAVE_TIMEOUT_MS = 15_000;

export async function sendFeedVerdict(id: string, verdict: FeedVerdictDto): Promise<string[]> {
  const data = await requestJson<{ preferences?: string[] }>("/api/pocket/feed", {
    method: "PATCH",
    body: JSON.stringify({ id, verdict }),
    keepalive: true, // still arrives when the app is closed right after the swipe
    signal: AbortSignal.timeout?.(FEED_SAVE_TIMEOUT_MS),
  });
  return Array.isArray(data.preferences) ? data.preferences : [];
}

export async function markFeedSeen(): Promise<void> {
  await requestJson<{ ok: boolean }>("/api/pocket/feed", {
    method: "PATCH",
    body: JSON.stringify({ markSeen: true }),
  });
}

export async function addFeedPreference(topic: string): Promise<string[]> {
  const data = await requestJson<{ preferences?: string[] }>("/api/pocket/feed", {
    method: "PATCH",
    body: JSON.stringify({ addPreference: topic }),
  });
  return Array.isArray(data.preferences) ? data.preferences : [];
}

export async function removeFeedPreference(topic: string): Promise<string[]> {
  const data = await requestJson<{ preferences?: string[] }>("/api/pocket/feed", {
    method: "PATCH",
    body: JSON.stringify({ removePreference: topic }),
  });
  return Array.isArray(data.preferences) ? data.preferences : [];
}
