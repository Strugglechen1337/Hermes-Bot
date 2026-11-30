import type { TodayRunDto } from "./hermesApi";

export interface TodayCounts {
  total: number;
  reported: number;
  silent: number;
  skipped: number;
  failed: number;
}

export function countToday(runs: TodayRunDto[]): TodayCounts {
  const c: TodayCounts = { total: runs.length, reported: 0, silent: 0, skipped: 0, failed: 0 };
  for (const r of runs) c[r.outcome] += 1;
  return c;
}

/** "52 Routine-Läufe · 8 mit Meldung · 30 still · 12 übersprungen · 2 Fehler" (zero parts left out). */
export function todayLine(c: TodayCounts): string {
  if (c.total === 0) return "Heute ist noch keine Routine gelaufen.";
  const parts = [`${c.total} Routine-${c.total === 1 ? "Lauf" : "Läufe"}`];
  if (c.reported) parts.push(`${c.reported} mit Meldung`);
  if (c.silent) parts.push(`${c.silent} still`);
  if (c.skipped) parts.push(`${c.skipped} übersprungen`);
  if (c.failed) parts.push(`${c.failed} ${c.failed === 1 ? "Fehler" : "Fehler"}`);
  return parts.join(" · ");
}

/** What is worth reading: runs that reported something or failed, newest first. */
export function notableRuns(runs: TodayRunDto[], max = 8): TodayRunDto[] {
  return runs
    .filter((r) => r.outcome === "reported" || r.outcome === "failed")
    .sort((a, b) => b.at - a.at)
    .slice(0, max);
}
