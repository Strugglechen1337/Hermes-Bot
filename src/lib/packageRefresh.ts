import type { HermesCronJob } from "../../shared/types";

const PACKAGE_JOB_RE =
  /packages\.json|\b(paket\w*|sendung\w*|lieferung\w*|versand\w*|tracking|dhl|dpd|ups|gls|package\w*|shipment\w*)\b/i;

const MAIL_FALLBACK_RE =
  /\b(mail\w*|e-?mail\w*|posteingang|inbox|imap|gmail|bestell\w*)\b/i;

export function packageJobProfile(job: HermesCronJob): string {
  const raw = (job.profile_name || job.profile || "default").toString().trim();
  return raw || "default";
}

function jobSearchText(job: HermesCronJob): string {
  return [job.name, job.prompt, job.script]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .join("\n");
}

export interface PickPackageRefreshJobsOptions {
  /** Bot profile names that already reported shipments in packages.json. */
  packageBots?: string[];
  /** Non-private/visible bot profile names allowed to be triggered. */
  allowedBots?: string[];
  /** Maximum number of routines to trigger on one refresh tap (default: 2). */
  maxJobs?: number;
}

/**
 * Selects enabled, non-private Hermes cron routines responsible for checking
 * shipping emails / updating `state/packages.json`.
 *
 * Never selects paused (`enabled === false`) routines or private bots outside `allowedBots`.
 */
export function pickPackageRefreshJobs(
  jobs: HermesCronJob[],
  options: PickPackageRefreshJobsOptions = {}
): HermesCronJob[] {
  const maxJobs = Math.max(1, options.maxJobs ?? 2);
  const allowedSet = options.allowedBots ? new Set(options.allowedBots) : null;
  const packageBotSet = new Set((options.packageBots || []).filter(Boolean));

  const eligible = jobs.filter((job) => {
    if (!job.enabled || job.state === "paused") return false;
    const profile = packageJobProfile(job);
    if (allowedSet && !allowedSet.has(profile)) return false;
    return true;
  });

  const tier1 = eligible.filter((job) => PACKAGE_JOB_RE.test(jobSearchText(job)));
  let candidates: HermesCronJob[];

  if (tier1.length > 0) {
    const onPackageBot =
      packageBotSet.size > 0
        ? tier1.filter((job) => packageBotSet.has(packageJobProfile(job)))
        : [];
    candidates = onPackageBot.length > 0 ? onPackageBot : tier1;
  } else if (packageBotSet.size > 0) {
    candidates = eligible.filter(
      (job) =>
        packageBotSet.has(packageJobProfile(job)) &&
        MAIL_FALLBACK_RE.test(jobSearchText(job))
    );
  } else {
    candidates = [];
  }

  // Prefer routines that explicitly mention `packages.json`, then name order.
  const sorted = [...candidates].sort((a, b) => {
    const aDirect = /packages\.json/i.test(jobSearchText(a)) ? 1 : 0;
    const bDirect = /packages\.json/i.test(jobSearchText(b)) ? 1 : 0;
    if (aDirect !== bDirect) return bDirect - aDirect;
    return (a.name || a.id).localeCompare(b.name || b.id, "de");
  });

  const seen = new Set<string>();
  const out: HermesCronJob[] = [];
  for (const job of sorted) {
    const key = `${packageJobProfile(job)}:${job.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(job);
    if (out.length >= maxJobs) break;
  }
  return out;
}
