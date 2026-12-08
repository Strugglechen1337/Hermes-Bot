import type { HermesCronJob, HermesModelOptionProvider } from "../../shared/types";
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
