import type { HermesModelOptionProvider } from "../../shared/types";

export type BotModelTier = "pro" | "balanced" | "fast";

export interface BotTierClassification {
  tier: BotModelTier;
  tierLabel: string;
  reason: string;
}

export interface SmartModelRecommendation extends BotTierClassification {
  provider: string;
  model: string;
}

export interface BotRoutingProfileInput {
  name: string;
  display_name?: string;
  bot_title?: string;
  description?: string;
  soul?: string;
  model?: string | null;
  provider?: string | null;
}

export interface BotModelUpgrade {
  profileName: string;
  displayName: string;
  currentModel: string;
  recommendation: SmartModelRecommendation;
}

const PRO_RE =
  /\b(cod(?:e|ing)|dev(?:elop)?|program|architekt|software|debug|github|it|admin|server|powershell|citrix|m365|entra|chief|chef|koordinator|recherche|research|analy[sz]|strategie|security|sicherheit)\b/i;

const FAST_RE =
  /\b(kalender|calendar|termin|mail|e-?mail|gmail|inbox|posteingang|paket|dhl|erinnerung|reminder|routine|cron|smart\s*home|home\s*assistant|hass|wetter|müll|abfall|notiz|todo|checkliste)\b/i;

const BALANCED_RE =
  /\b(einkauf|shop|deal|angebot|preis|news|nachrichten|briefing|reise|urlaub|koch|rezept|fitness|alltag|text|schreib)\b/i;

/**
 * Classifies a bot profile into a GPT model tier based on its role/name/description
 * so heavy coding/IT/research bots use the flagship GPT model while frequent
 * calendar/mail/routine bots use a faster, more quota-efficient GPT model.
 */
export function classifyBotModelTier(profile: BotRoutingProfileInput): BotTierClassification {
  const name = (profile.name || "").trim().toLowerCase();
  const combined = [
    profile.name,
    profile.bot_title,
    profile.display_name,
    profile.description,
    profile.soul,
  ]
    .filter(Boolean)
    .join(" ");

  if (name === "default" || name === "hermes" || PRO_RE.test(combined)) {
    return {
      tier: "pro",
      tierLabel: "Pro · Komplex",
      reason: "Starkes Flaggschiff-Modell für Coding, IT, Recherche & Koordination.",
    };
  }

  if (FAST_RE.test(combined)) {
    return {
      tier: "fast",
      tierLabel: "Schnell · Sparsam",
      reason: "Schnelles, kontingentschonendes Modell für Mails, Kalender & Routinen.",
    };
  }

  if (BALANCED_RE.test(combined)) {
    return {
      tier: "balanced",
      tierLabel: "Ausgewogen · Alltag",
      reason: "Gutes Verhältnis aus Tempo, Qualität & Quota für News, Einkauf & Alltag.",
    };
  }

  return {
    tier: "balanced",
    tierLabel: "Ausgewogen · Alltag",
    reason: "Universelles Standard-Modell mit gutem Verhältnis aus Qualität & Tempo.",
  };
}

function uniqueModels(provider: HermesModelOptionProvider): string[] {
  const merged = [
    ...(Array.isArray(provider.featured_models) ? provider.featured_models : []),
    ...(Array.isArray(provider.models) ? provider.models : []),
  ]
    .map((m) => String(m || "").trim())
    .filter(Boolean);
  return Array.from(new Set(merged));
}

function isNanoModel(m: string): boolean {
  return /\b(?:nano|flash-lite|lite)\b/i.test(m);
}

function isMiniModel(m: string): boolean {
  return /\b(?:mini|spark|fast|haiku)\b/i.test(m) && !isNanoModel(m);
}

function isUnsupportedOnCodexOAuth(m: string): boolean {
  // ChatGPT OAuth (openai-codex) rejects gpt-5.4-mini / gpt-5.4-nano with
  // "Model entitlement rejection" on standard plans, and spark is Pro-only.
  const lower = m.toLowerCase();
  return (
    lower.includes("5.4-mini") ||
    lower.includes("5.4-nano") ||
    lower.includes("-spark") ||
    lower.endsWith("-pro")
  );
}

function isCodexOrFlagshipGpt(m: string): boolean {
  const lower = m.toLowerCase();
  return lower.includes("gpt") && !isMiniModel(lower) && !isNanoModel(lower);
}

/** Extracts a comparable numeric version from a model ID (e.g. gpt-6.4-sol -> 6.04, gpt-7-terra -> 7.0). */
export function extractModelVersion(modelId: string): number {
  const m = String(modelId || "").match(/(?:^|[^0-9])(\d+)(?:\.(\d+))?(?:[^0-9]|$)/);
  if (!m) return 0;
  const major = Number(m[1]) || 0;
  const minor = m[2] ? Number(m[2]) : 0;
  return major * 100 + minor;
}

function pickHighestVersion(pool: string[], predicate: (m: string) => boolean, tieBreak?: (m: string) => number): string | undefined {
  const matches = pool.filter(predicate);
  if (matches.length === 0) return undefined;
  return [...matches].sort((a, b) => {
    const verDiff = extractModelVersion(b) - extractModelVersion(a);
    if (verDiff !== 0) return verDiff;
    if (tieBreak) {
      const tbDiff = tieBreak(b) - tieBreak(a);
      if (tbDiff !== 0) return tbDiff;
    }
    return 0;
  })[0];
}

/**
 * Picks the best matching live GPT model from Hermes's configured `openai-codex`
 * (or `openai`) provider for the given bot profile, automatically preferring newer
 * model versions when providers publish new releases.
 */
export function recommendGptModelForBot(
  profile: BotRoutingProfileInput,
  providers: HermesModelOptionProvider[]
): SmartModelRecommendation | null {
  const gptProvider =
    providers.find((p) => p.slug === "openai-codex" && p.is_current) ||
    providers.find((p) => p.slug === "openai-codex") ||
    providers.find((p) => p.slug === "openai" && p.is_current) ||
    providers.find((p) => p.slug === "openai");

  if (!gptProvider) return null;

  const isCodexOAuth = gptProvider.slug === "openai-codex";
  const rawModels = uniqueModels(gptProvider);
  const filteredModels = isCodexOAuth
    ? rawModels.filter((m) => !isUnsupportedOnCodexOAuth(m))
    : rawModels;
  const gptModels = filteredModels.filter((m) => m.toLowerCase().includes("gpt"));
  const pool = gptModels.length > 0 ? gptModels : filteredModels;
  if (pool.length === 0) return null;

  const classification = classifyBotModelTier(profile);
  let chosen: string;

  if (isCodexOAuth) {
    // Dynamically pick the newest version in each verified Codex OAuth tier:
    // - Pro: newest -astra / -sol (or newest flagship GPT)
    // - Balanced: newest -terra (or pro fallback)
    // - Fast/Efficient: newest -luna (or balanced fallback)
    const proModel =
      pickHighestVersion(
        pool,
        (m) => /(?:^|-)sol$|(?:^|-)astra$/i.test(m),
        (m) => (/(?:^|-)astra$/i.test(m) ? 2 : 1)
      ) ||
      pickHighestVersion(pool, isCodexOrFlagshipGpt) ||
      pool[0];

    const balancedModel =
      pickHighestVersion(pool, (m) => /(?:^|-)terra$/i.test(m)) || proModel;

    const fastModel =
      pickHighestVersion(pool, (m) => /(?:^|-)luna$/i.test(m)) || balancedModel;

    if (classification.tier === "fast") {
      chosen = fastModel;
    } else if (classification.tier === "balanced") {
      chosen = balancedModel;
    } else {
      chosen = proModel;
    }
  } else {
    const flagship = pickHighestVersion(pool, isCodexOrFlagshipGpt) || pool[0];
    const mini = pickHighestVersion(pool, isMiniModel);
    const nano = pickHighestVersion(pool, isNanoModel);
    if (classification.tier === "fast") {
      chosen = nano || mini || flagship;
    } else if (classification.tier === "balanced") {
      chosen = mini || flagship;
    } else {
      chosen = flagship;
    }
  }

  return {
    provider: gptProvider.slug,
    model: chosen,
    ...classification,
  };
}

export function buildAutoAssignPlan(
  profiles: BotRoutingProfileInput[],
  providers: HermesModelOptionProvider[]
): Array<{ profileName: string; recommendation: SmartModelRecommendation }> {
  const plan: Array<{ profileName: string; recommendation: SmartModelRecommendation }> = [];
  for (const prof of profiles) {
    const rec = recommendGptModelForBot(prof, providers);
    if (rec) {
      plan.push({ profileName: prof.name, recommendation: rec });
    }
  }
  return plan;
}

function isOpenAiFamilyBot(prof: BotRoutingProfileInput): boolean {
  const provider = (prof.provider || "").trim().toLowerCase();
  if (provider) {
    return provider === "openai" || provider === "openai-codex";
  }
  const model = (prof.model || "").trim().toLowerCase();
  if (!model) return false;
  return /\bgpt\b|^o[134](?:-|$)|codex/i.test(model);
}

/**
 * Finds bots that would benefit from a genuinely newer model version in the live
 * provider catalog (never churns bots already on the latest or manually higher version,
 * and never overwrites non-OpenAI bots like Anthropic/Gemini/DeepSeek/Grok/Ollama).
 */
export function detectBotModelUpgrades(
  profiles: BotRoutingProfileInput[],
  providers: HermesModelOptionProvider[]
): BotModelUpgrade[] {
  const upgrades: BotModelUpgrade[] = [];
  for (const prof of profiles) {
    if (!isOpenAiFamilyBot(prof)) continue;
    const rec = recommendGptModelForBot(prof, providers);
    if (!rec) continue;
    const current = (prof.model || "").trim();
    if (!current || current.toLowerCase() === rec.model.toLowerCase()) continue;
    const currentVer = extractModelVersion(current);
    const recVer = extractModelVersion(rec.model);
    if (recVer > currentVer || isUnsupportedOnCodexOAuth(current)) {
      upgrades.push({
        profileName: prof.name,
        displayName: prof.display_name || prof.name,
        currentModel: current,
        recommendation: rec,
      });
    }
  }
  return upgrades;
}
