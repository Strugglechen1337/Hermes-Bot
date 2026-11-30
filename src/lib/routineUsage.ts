/** What a routine cost and did over the last week (from /api/pocket/routine-usage). */
export interface RoutineUsage {
  runs: number;
  skipped: number;
  silent: number;
  tokens: number;
  lastAt: number | null;
  lastEnd: string;
}

export type RoutineUsageByBot = Record<string, Record<string, RoutineUsage>>;

/** "2,1 Mio." / "340 Tsd." / "850" tokens, German style. */
export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString("de-DE", { maximumFractionDigits: n >= 10_000_000 ? 0 : 1 })} Mio.`;
  if (n >= 1_000) return `${Math.round(n / 1_000).toLocaleString("de-DE")} Tsd.`;
  return String(Math.round(n));
}

export function totalRoutineTokens(usage: RoutineUsageByBot): number {
  let sum = 0;
  for (const bot of Object.values(usage)) for (const u of Object.values(bot)) sum += u.tokens;
  return sum;
}

/** Share of the runs that used the AI but had nothing to report (0–100), or null with too few runs to say. */
export function emptyRunShare(u: RoutineUsage): number | null {
  const aiRuns = u.runs - u.skipped;
  if (aiRuns < 4) return null;
  return Math.round((u.silent / aiRuns) * 100);
}

/** The one line under a routine: "Woche: 2,1 Mio. Token · 75 % ohne Ergebnis". */
export function usageLine(u: RoutineUsage | undefined): string {
  if (!u || u.runs === 0) return "";
  const parts = [`Woche: ${formatTokens(u.tokens)} Token`];
  const empty = emptyRunShare(u);
  if (empty !== null && empty >= 50) parts.push(`${empty} % ohne Ergebnis`);
  if (u.skipped > 0) parts.push(`${u.skipped}× übersprungen`);
  return parts.join(" · ");
}
