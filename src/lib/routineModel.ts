import type { HermesCronJob, HermesModelOptionProvider } from "../../shared/types";
import { emptyRunShare, type RoutineUsage } from "./routineUsage";
import { extractModelVersion } from "./smartModelRouting";

export type RoutineModelTier = "fast" | "balanced" | "bot";

export interface RoutineModelChoice {
  tier: RoutineModelTier;
  title: string;
  subtitle: string;
  badge: string;
  model: string | null;
  provider: string | null;
}

const DEFAULT_FAST_MODEL = "gpt-6-luna";
const DEFAULT_BALANCED_MODEL = "gpt-6.1-terra";
const DEFAULT_PROVIDER = "openai-codex";

function pickNewestMatching(pool: string[], re: RegExp): string | null {
  const matches = pool.filter((m) => re.test(m));
  if (matches.length === 0) return null;
  return [...matches].sort((a, b) => extractModelVersion(b) - extractModelVersion(a))[0];
}

/**
 * Resolves the 3 routine model presets from the live Hermes model catalog
 * (falling back to the verified Codex OAuth defaults if catalog hasn't loaded yet).
 */
export function resolveRoutineModelChoices(
  providers: HermesModelOptionProvider[] = []
): RoutineModelChoice[] {
  const codex =
    providers.find((p) => p.slug === "openai-codex" && p.is_current) ||
    providers.find((p) => p.slug === "openai-codex") ||
    providers.find((p) => p.slug === "openai");

  const pool = codex
    ? Array.from(
        new Set(
          [...(codex.featured_models || []), ...(codex.models || [])]
            .map((m) => String(m || "").trim())
            .filter(Boolean)
        )
      )
    : [];

  const providerSlug = codex?.slug || DEFAULT_PROVIDER;
  const fastModel = pickNewestMatching(pool, /(?:^|-)luna$/i) || DEFAULT_FAST_MODEL;
  const balancedModel = pickNewestMatching(pool, /(?:^|-)terra$/i) || DEFAULT_BALANCED_MODEL;

  return [
    {
      tier: "fast",
      title: "Sparsam · Luna",
      subtitle: "Für kleine wiederkehrende Checks, Erinnerungen, Mails & Kalender",
      badge: "Luna",
      model: fastModel,
      provider: providerSlug,
    },
    {
      tier: "balanced",
      title: "Ausgewogen · Terra",
      subtitle: "Für Briefings, News, Angebote & Browser-Checks",
      badge: "Terra",
      model: balancedModel,
      provider: providerSlug,
    },
    {
      tier: "bot",
      title: "Stark · Bot-Modell",
      subtitle: "Nutzt das Live-Modell des Bots (für komplexe Analysen, inkl. Fallback)",
      badge: "Bot-Modell",
      model: null,
      provider: null,
    },
  ];
}

/** Classifies a cron job's currently configured model into one of the 3 UI tiers (or "custom"). */
export function classifyRoutineJobModel(job: Pick<HermesCronJob, "model" | "no_agent">): {
  tier: RoutineModelTier | "custom" | "script";
  badge: string;
} {
  if (job.no_agent) {
    return { tier: "script", badge: "Skript" };
  }
  const m = (job.model || "").trim();
  if (!m) {
    return { tier: "bot", badge: "Bot-Modell" };
  }
  if (/(?:^|-)luna$/i.test(m) || /\b(mini|nano|haiku|flash)\b/i.test(m)) {
    return { tier: "fast", badge: "Luna" };
  }
  if (/(?:^|-)terra$/i.test(m)) {
    return { tier: "balanced", badge: "Terra" };
  }
  const short = m.replace(/^gpt-/i, "GPT-").slice(0, 18);
  return { tier: "custom", badge: short };
}

export const ROUTINE_SCHEDULE_PRESETS: Array<{ label: string; expr: string }> = [
  { label: "Täglich 08:00", expr: "0 8 * * *" },
  { label: "Werktags 07:00", expr: "0 7 * * 1-5" },
  { label: "Alle 30 Min.", expr: "every 30m" },
  { label: "Alle 60 Min.", expr: "every 60m" },
  { label: "Sonntags 18:00", expr: "0 18 * * 0" },
];

export interface RoutineModelRecommendation {
  tier: RoutineModelTier;
  reason: string;
}

const HIGH_FREQ_SCHEDULE_RE =
  /(?:every\s+(?:[1-9]|[1-5]\d|60)\s*m\b|\*\/(?:[1-9]|[1-5]\d)\s+\*|every\s+[1-3]\s*h\b|\d+\s+\*\/[1-3]\s+\*)/i;

const COMPLEX_ROUTINE_RE =
  /(sicherheitslück|schwachstell|debug|fehleranalyse|prognose|abrechnung|\bcode\b|programmier|architekt|strategie|deep\s*dive|tiefenanalyse|vergleichsanalyse)/i;

const ALWAYS_FAST_ROUTINE_RE =
  /(erinnerung|geburtstag|hochzeitstag|urlaubstag|krankenkassenkarte|publish-feed|\bfeed\b|kalender|arbeitskalender|export-erinnerung|regenradar|retention|backupwächter|auto-update\s*report|credits\s*prüfen|speicherwachstum)/i;

const BALANCED_ROUTINE_RE =
  /(briefing|tagesüberblick|wochenvorschau|eilmeldung|\bnews\b|nachrichten|angebot|preiswächter|\bdeal\b|\brewe\b|\bcombi\b|einkauf|browser|recherche|cookidoo|wochenmenü|unternehmung|radar|musik|youtube|second-brain)/i;

const FAST_ROUTINE_RE =
  /(abfahrt|termin|e-?mail|\bmail\b|triage|paket|\bdhl\b|zählerstand|zählerständ|wetter|backup|healthcheck|wächter|export|check|prüf|status)/i;

/**
 * Analyzes a routine's name, prompt, schedule frequency, and recent 7-day usage
 * to recommend the most suitable model tier (`fast` = Luna, `balanced` = Terra,
 * or `bot` = the bot's live model) along with a concise German explanation.
 */
export function recommendRoutineModelTier(input: {
  name?: string | null;
  prompt?: string | null;
  schedule?: string | null;
  usage?: RoutineUsage;
}): RoutineModelRecommendation {
  const combined = `${input.name || ""} ${input.prompt || ""}`.trim();
  const sched = (input.schedule || "").trim();
  const highFreq = HIGH_FREQ_SCHEDULE_RE.test(sched);
  const runs = input.usage?.runs ?? 0;
  const emptyPct = input.usage ? emptyRunShare(input.usage) : null;
  const emptyRatio =
    emptyPct !== null
      ? emptyPct / 100
      : runs >= 4 && input.usage
        ? (input.usage.skipped || 0) / runs
        : 0;

  if (highFreq) {
    return {
      tier: "fast",
      reason: "Läuft sehr häufig – Luna spart hier am meisten Kontingent.",
    };
  }

  if (ALWAYS_FAST_ROUTINE_RE.test(input.name || "") || /publish-feed/i.test(input.prompt || "")) {
    return {
      tier: "fast",
      reason: "Kalender-, Erinnerungs- oder Feed-Routine – Luna erledigt das schnell und extrem sparsam.",
    };
  }

  if (COMPLEX_ROUTINE_RE.test(combined)) {
    return {
      tier: "bot",
      reason: "Komplexe Analyse-/IT-Aufgabe – das starke Bot-Modell liefert hier die höchste Genauigkeit.",
    };
  }

  if (BALANCED_ROUTINE_RE.test(combined)) {
    return {
      tier: "balanced",
      reason: "Briefing, Angebote oder Web-Check – Terra bietet das beste Verhältnis aus Qualität und Tempo.",
    };
  }

  if (emptyRatio >= 0.6) {
    return {
      tier: "fast",
      reason: "Meist ohne Änderung oder übersprungen – Luna reicht völlig und schont das Limit.",
    };
  }

  if (FAST_ROUTINE_RE.test(combined)) {
    return {
      tier: "fast",
      reason: "Feste Erinnerung, Prüfung oder Status-Routine – Luna ist schnell und sehr sparsam.",
    };
  }

  return {
    tier: "fast",
    reason: "Für klare wiederkehrende Aufgaben ist Luna der sparsamste Standard.",
  };
}

export interface RoutineRecommendationItem {
  job: HermesCronJob;
  profileName: string;
  currentTier: RoutineModelTier | "custom";
  currentBadge: string;
  recommended: RoutineModelRecommendation;
  recommendedChoice: RoutineModelChoice;
}

/** The schedule as stored (`every 5m` or a cron line), not the German wording shown on screen. */
export function rawRoutineSchedule(job: HermesCronJob): string {
  return job.schedule_display || job.schedule?.display || job.schedule?.expr || job.schedule?.run_at || "";
}

/**
 * Returns all AI-backed routines whose current model differs from the recommended tier,
 * sorted by active status first and 7-day token consumption descending.
 */
export function buildRoutineRecommendations(
  jobs: HermesCronJob[],
  choices: RoutineModelChoice[],
  getProfile: (job: HermesCronJob) => string,
  getUsage?: (job: HermesCronJob) => RoutineUsage | undefined
): RoutineRecommendationItem[] {
  const byTier = new Map(choices.map((c) => [c.tier, c]));
  const items: RoutineRecommendationItem[] = [];

  for (const job of jobs) {
    if (job.no_agent) continue;
    const current = classifyRoutineJobModel(job);
    if (current.tier === "script") continue;
    const sched = rawRoutineSchedule(job);
    const rec = recommendRoutineModelTier({
      name: job.name,
      prompt: job.prompt,
      schedule: sched,
      usage: getUsage?.(job),
    });
    if (current.tier === rec.tier) continue;
    const choice = byTier.get(rec.tier);
    if (!choice) continue;
    items.push({
      job,
      profileName: getProfile(job),
      currentTier: current.tier,
      currentBadge: current.badge,
      recommended: rec,
      recommendedChoice: choice,
    });
  }

  return items.sort((a, b) => {
    const aActive = a.job.enabled && a.job.state !== "paused" ? 1 : 0;
    const bActive = b.job.enabled && b.job.state !== "paused" ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    const aTok = getUsage?.(a.job)?.tokens ?? 0;
    const bTok = getUsage?.(b.job)?.tokens ?? 0;
    return bTok - aTok;
  });
}
