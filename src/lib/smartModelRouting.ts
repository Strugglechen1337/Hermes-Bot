import type { HermesModelOptionProvider } from "../../shared/types";

export type BotModelTier = "pro" | "balanced" | "fast";
export type SmartModelStrategy = "smart_eco" | "ultra_eco" | "power";

export interface SmartModelStrategyMeta {
  id: SmartModelStrategy;
  label: string;
  badge: string;
  description: string;
}

export const SMART_MODEL_STRATEGIES: SmartModelStrategyMeta[] = [
  {
    id: "smart_eco",
    label: "Gut & Sparsam",
    badge: "Empfohlen · Kleines Abo",
    description:
      "Nur Coding bekommt das Flaggschiff; IT, Chef, Recherche & Alltag laufen stark und sparsam auf Terra; Mails, Kalender & Hintergrund auf Luna.",
  },
  {
    id: "ultra_eco",
    label: "Max. Sparsam",
    badge: "Ultra-Eco",
    description:
      "Kein teures Flaggschiff: Coding, IT & Browser-Bots laufen auf Terra, alle übrigen Bots auf Luna – maximale Laufzeit im kleinsten Abo.",
  },
  {
    id: "power",
    label: "Leistung",
    badge: "Großes Abo",
    description:
      "Coding, IT, Chef-Koordinator & Recherche auf dem stärksten Flaggschiff, Alltag auf Terra, Mails & Kalender auf Luna.",
  },
];

const STRATEGY_STORAGE_KEY = "hp.smartModelStrategy";

export function loadSmartModelStrategy(): SmartModelStrategy {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STRATEGY_STORAGE_KEY) : null;
    if (raw === "smart_eco" || raw === "ultra_eco" || raw === "power") return raw;
  } catch {
    // ignore storage errors
  }
  return "smart_eco";
}

export function saveSmartModelStrategy(strategy: SmartModelStrategy): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STRATEGY_STORAGE_KEY, strategy);
    }
  } catch {
    // ignore storage errors
  }
}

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

const CODING_RE =
  /\b(cod(?:e|ing)|dev(?:elop)?|program|architekt|software|debug|github|repo|typescript|python)\b/i;

const COMPLEX_NON_CODING_RE =
  /\b(it|admin|server|powershell|citrix|m365|entra|chief|chef|koordinator|recherche|research|analy[sz]|strategie|security|sicherheit)\b/i;

const BROWSER_OR_SHOP_RE =
  /\b(einkauf|shop|deal|angebot|preis|browser|recherche|research)\b/i;

const FAST_RE =
  /\b(kalender|calendar|termin|mail|e-?mail|gmail|inbox|posteingang|paket|dhl|erinnerung|reminder|routine|cron|smart\s*home|home\s*assistant|hass|wetter|müll|abfall|notiz|todo|checkliste)\b/i;

const BALANCED_RE =
  /\b(einkauf|shop|deal|angebot|preis|news|nachrichten|briefing|reise|urlaub|koch|rezept|fitness|alltag|text|schreib|privat)\b/i;

/**
 * Classifies a bot profile into a GPT model tier based on its role/name/description
 * and the selected budget strategy (`smart_eco` = Gut & Sparsam by default).
 */
export function classifyBotModelTier(
  profile: BotRoutingProfileInput,
  strategy: SmartModelStrategy = loadSmartModelStrategy()
): BotTierClassification {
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

  const isDefault = name === "default" || name === "hermes";
  const isCoding = CODING_RE.test(combined);
  const isComplexNonCoding = COMPLEX_NON_CODING_RE.test(combined);
  const isFast = FAST_RE.test(combined);
  const isBrowserOrShop = BROWSER_OR_SHOP_RE.test(combined);
  const isBalanced = BALANCED_RE.test(combined);

  // Ultra-Eco: never assign the expensive flagship; keep Coding/IT/Browser on Balanced, rest on Fast.
  if (strategy === "ultra_eco") {
    if (isCoding || isComplexNonCoding || isBrowserOrShop) {
      return {
        tier: "balanced",
        tierLabel: "Ausgewogen · Sparsam",
        reason: "Stark genug für Coding, IT, Recherche & Browser – deutlich sparsamer als das Flaggschiff.",
      };
    }
    return {
      tier: "fast",
      tierLabel: "Ultra-Sparsam",
      reason: "Maximale Laufzeit fürs kleine Abo – schnell und extrem kontingentschonend.",
    };
  }

  // Power (Großes Abo): Coding, IT, Chief & Research get Pro; Mail/Calendar/default get Fast.
  if (strategy === "power") {
    if (isCoding || isComplexNonCoding) {
      return {
        tier: "pro",
        tierLabel: "Pro · Leistung",
        reason: "Starkes Flaggschiff-Modell für Coding, IT, Recherche & Koordination.",
      };
    }
    if (isDefault || isFast) {
      return {
        tier: "fast",
        tierLabel: "Schnell · Sparsam",
        reason: "Schnelles, kontingentschonendes Modell für Mails, Kalender & Hintergrund-Routinen.",
      };
    }
    return {
      tier: "balanced",
      tierLabel: "Ausgewogen · Alltag",
      reason: "Gutes Verhältnis aus Tempo, Qualität & Quota für News, Einkauf & Alltag.",
    };
  }

  // Default: Smart-Eco ("Gut & Sparsam" — ideal for small subscriptions & smart daily savings)
  if (isCoding) {
    return {
      tier: "pro",
      tierLabel: "Pro · Coding",
      reason: "Nur für anspruchsvolles Coding & Debugging – dort zahlt sich das Flaggschiff wirklich aus.",
    };
  }

  if (isComplexNonCoding) {
    return {
      tier: "balanced",
      tierLabel: "Gut & Sparsam",
      reason: "Sehr hohe Qualität für IT, Chef-Koordination & Recherche bei spürbar geringerem Verbrauch als Flaggschiff.",
    };
  }

  if (isDefault || isFast) {
    return {
      tier: "fast",
      tierLabel: "Sparsam · Schnell",
      reason: "Perfekt für Mails, Kalender, Pakete & Hintergrund-Routinen – schont dein Abo-Limit maximal.",
    };
  }

  if (isBalanced) {
    return {
      tier: "balanced",
      tierLabel: "Gut & Sparsam",
      reason: "Ideal für News, Einkauf, Browser & Alltag – stark und kontingentschonend.",
    };
  }

  return {
    tier: "balanced",
    tierLabel: "Gut & Sparsam",
    reason: "Universelles, sparsames Alltags-Modell mit starkem Qualitäts-/Verbrauchs-Verhältnis.",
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

/** Extracts a comparable numeric version from a model ID (e.g. gpt-6.4-sol -> 604, gpt-7-terra -> 700). */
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
 * (or `openai`) provider for the given bot profile & budget strategy.
 */
export function recommendGptModelForBot(
  profile: BotRoutingProfileInput,
  providers: HermesModelOptionProvider[],
  strategy: SmartModelStrategy = loadSmartModelStrategy()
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

  const classification = classifyBotModelTier(profile, strategy);
  let chosen: string;

  if (isCodexOAuth) {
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
  providers: HermesModelOptionProvider[],
  strategy: SmartModelStrategy = loadSmartModelStrategy()
): Array<{ profileName: string; recommendation: SmartModelRecommendation }> {
  const plan: Array<{ profileName: string; recommendation: SmartModelRecommendation }> = [];
  for (const prof of profiles) {
    const rec = recommendGptModelForBot(prof, providers, strategy);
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
 * Returns every OpenAI-family bot whose current model differs from the target
 * strategy's recommendation (used for the 1-tap "Gut & Sparsam" optimizer).
 */
export function buildSmartOptimizationDiff(
  profiles: BotRoutingProfileInput[],
  providers: HermesModelOptionProvider[],
  strategy: SmartModelStrategy = loadSmartModelStrategy()
): BotModelUpgrade[] {
  const diffs: BotModelUpgrade[] = [];
  for (const prof of profiles) {
    if ((prof.provider || prof.model) && !isOpenAiFamilyBot(prof)) continue;
    const rec = recommendGptModelForBot(prof, providers, strategy);
    if (!rec) continue;
    const current = (prof.model || "").trim();
    if (current.toLowerCase() === rec.model.toLowerCase()) continue;
    diffs.push({
      profileName: prof.name,
      displayName: prof.display_name || prof.name,
      currentModel: current || "Standard",
      recommendation: rec,
    });
  }
  return diffs;
}

/**
 * Finds bots that would benefit from a genuinely newer model version in the live
 * provider catalog (never churns bots already on the latest or manually higher version,
 * and never overwrites non-OpenAI bots like Anthropic/Gemini/DeepSeek/Grok/Ollama).
 */
export function detectBotModelUpgrades(
  profiles: BotRoutingProfileInput[],
  providers: HermesModelOptionProvider[],
  strategy: SmartModelStrategy = loadSmartModelStrategy()
): BotModelUpgrade[] {
  const upgrades: BotModelUpgrade[] = [];
  for (const prof of profiles) {
    if (!isOpenAiFamilyBot(prof)) continue;
    const rec = recommendGptModelForBot(prof, providers, strategy);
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
