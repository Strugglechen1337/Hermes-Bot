import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  X,
  Zap,
} from "lucide-react";
import type { HermesCronJob, HermesCronRun, HermesProfile } from "../../shared/types";
import { getProfileAvatarByName } from "../lib/botTheme";
import { formatRelativeTime, formatUpcoming, toTimestampMs } from "../lib/format";
import { humanSchedule } from "../lib/scheduleText";
import {
  fetchCronJobRuns,
  fetchCronJobs,
  pauseCronJob,
  resumeCronJob,
  triggerCronJob,
} from "../lib/hermesApi";
import { emptyRunShare, formatTokens, totalRoutineTokens, usageLine, type RoutineUsageByBot } from "../lib/routineUsage";
import { BotAvatar } from "./BotAvatar";
import { ConfirmSheet } from "./ConfirmSheet";
import { Sheet } from "./Sheet";

interface RoutinesViewProps {
  profiles: HermesProfile[];
  /** the bots' pictures, as everywhere else in the app (initials when a bot has none) */
  avatars?: Record<string, string>;
}

type PendingRoutineAction =
  | { kind: "resume"; job: HermesCronJob }
  | { kind: "trigger"; job: HermesCronJob }
  | null;

function jobProfileName(job: HermesCronJob): string {
  return job.profile || job.profile_name || "default";
}

function formatSchedule(job: HermesCronJob): string {
  return humanSchedule(job.schedule_display || job.schedule?.display || job.schedule?.expr || job.schedule?.run_at);
}

/** Where a routine's result goes, in words. */
function deliverText(deliver: string | null | undefined): string {
  const d = (deliver || "").trim().toLowerCase();
  if (!d || d === "origin") return "in den Chat des Bots";
  if (d === "local") return "nur gespeichert, ohne Nachricht";
  if (d === "none") return "nirgends";
  return d.charAt(0).toUpperCase() + d.slice(1);
}

function isJobPaused(job: HermesCronJob): boolean {
  return !job.enabled || job.state === "paused";
}

export const RoutinesView: React.FC<RoutinesViewProps> = ({ profiles, avatars = {} }) => {
  const [jobs, setJobs] = useState<HermesCronJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profileFilter, setProfileFilter] = useState<string>("all");
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [pendingAction, setPendingAction] = useState<PendingRoutineAction>(null);
  const [detailJob, setDetailJob] = useState<HermesCronJob | null>(null);
  const [runs, setRuns] = useState<HermesCronRun[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(false);
  const detailReqSeqRef = useRef(0);
  // last week's runs and tokens per bot and routine name (read by the server from the session store)
  const [usage, setUsage] = useState<RoutineUsageByBot>({});

  // Only show routines for visible/allowed profiles (never leak PIN-locked Private Vault or hidden bots)
  const allowedProfileSet = useMemo(() => {
    if (profiles.length === 0) return null;
    return new Set(profiles.map((p) => p.name));
  }, [profiles]);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rawList = await fetchCronJobs("all");
      const list = allowedProfileSet
        ? rawList.filter((j) => allowedProfileSet.has(jobProfileName(j)))
        : rawList;
      setJobs(list);
      setDetailJob((prev) => (prev ? list.find((j) => j.id === prev.id) ?? prev : null));
      const bots = Array.from(new Set(list.map(jobProfileName)));
      if (bots.length > 0) {
        void fetch(`/api/pocket/routine-usage?profiles=${encodeURIComponent(bots.join(","))}`, { credentials: "same-origin" })
          .then((r) => (r.ok ? r.json() : null))
          .then((d: { usage?: RoutineUsageByBot } | null) => {
            if (d?.usage && typeof d.usage === "object") setUsage(d.usage);
          })
          .catch(() => undefined);
      } else {
        setUsage({});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Routinen konnten nicht geladen werden.");
    } finally {
      setLoading(false);
    }
  }, [allowedProfileSet]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  // Active ones first, by their next run; paused ones after, by name.
  const filteredJobs = useMemo(() => {
    const list = profileFilter === "all" ? jobs : jobs.filter((j) => jobProfileName(j) === profileFilter);
    return [...list].sort((a, b) => {
      const pa = isJobPaused(a) ? 1 : 0;
      const pb = isJobPaused(b) ? 1 : 0;
      if (pa !== pb) return pa - pb;
      if (!pa) return (toTimestampMs(a.next_run_at) ?? Infinity) - (toTimestampMs(b.next_run_at) ?? Infinity);
      return (a.name || "").localeCompare(b.name || "", "de");
    });
  }, [jobs, profileFilter]);

  const usageOf = (job: HermesCronJob) => (job.name ? usage[jobProfileName(job)]?.[job.name.trim()] : undefined);
  const weekTokens = useMemo(() => totalRoutineTokens(usage), [usage]);
  // the biggest consumer is named when it alone takes at least a third of all routines' tokens
  const topConsumerKey = useMemo(() => {
    let best: { key: string; tokens: number } | null = null;
    for (const [bot, byName] of Object.entries(usage))
      for (const [name, u] of Object.entries(byName)) if (!best || u.tokens > best.tokens) best = { key: `${bot}:${name}`, tokens: u.tokens };
    return best && weekTokens > 0 && best.tokens / weekTokens >= 1 / 3 ? best.key : null;
  }, [usage, weekTokens]);

  const availableFilterProfiles = useMemo(() => {
    const names = new Set<string>(jobs.map(jobProfileName));
    for (const p of profiles) {
      if (p.name === "mika") names.add("mika");
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, "de"));
  }, [jobs, profiles]);

  async function openDetail(job: HermesCronJob) {
    const seq = ++detailReqSeqRef.current;
    setDetailJob(job);
    setRuns([]);
    setLoadingRuns(true);
    try {
      const history = await fetchCronJobRuns(job.id, jobProfileName(job), 15);
      if (detailReqSeqRef.current === seq) setRuns(history);
    } catch {
      if (detailReqSeqRef.current === seq) setRuns([]);
    } finally {
      if (detailReqSeqRef.current === seq) setLoadingRuns(false);
    }
  }

  async function handlePause(job: HermesCronJob) {
    setBusyJobId(job.id);
    setFeedback(null);
    setError(null);
    try {
      await pauseCronJob(job.id, jobProfileName(job));
      setFeedback(`Routine „${job.name || job.id}“ wurde pausiert.`);
      await loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Routine konnte nicht pausiert werden.");
    } finally {
      setBusyJobId(null);
    }
  }

  async function handleConfirmedAction() {
    if (!pendingAction) return;
    const { kind, job } = pendingAction;
    setBusyJobId(job.id);
    setFeedback(null);
    setError(null);
    try {
      if (kind === "resume") {
        await resumeCronJob(job.id, jobProfileName(job));
        setFeedback(`Routine „${job.name || job.id}“ wurde aktiviert.`);
      } else {
        await triggerCronJob(job.id, jobProfileName(job));
        setFeedback(`Routine „${job.name || job.id}“ wurde einmalig gestartet.`);
      }
      setPendingAction(null);
      await loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Aktion fehlgeschlagen.");
    } finally {
      setBusyJobId(null);
    }
  }

  return (
    <div>
      <p className="routine-hint">
        <ShieldAlert size={14} /> Neue und importierte Routinen bleiben pausiert, bis du sie einschaltest.
      </p>

      {feedback && (
        <div className="notice ok" style={{ marginBottom: 12 }}>
          <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="notice err" style={{ marginBottom: 12 }}>
          <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {availableFilterProfiles.length > 0 && (
        <div className="chip-row" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className={`chip ${profileFilter === "all" ? "selected" : ""}`}
            onClick={() => setProfileFilter("all")}
          >
            Alle ({jobs.length})
          </button>
          {availableFilterProfiles.map((name) => (
            <button
              key={name}
              type="button"
              className={`chip ${profileFilter === name ? "selected" : ""}`}
              onClick={() => setProfileFilter(name)}
            >
              {getProfileAvatarByName(name, profiles).label}
            </button>
          ))}
        </div>
      )}

      {weekTokens > 0 && (
        <p className="routine-week-total">
          Letzte 7 Tage: <strong>{formatTokens(weekTokens)} Token</strong> durch Routinen
        </p>
      )}

      <div className="section-header">
        <h2 className="section-title">Routinen ({filteredJobs.length})</h2>
        <button
          type="button"
          className="icon-btn ghost"
          aria-label="Routinen aktualisieren"
          style={{ minWidth: 34, minHeight: 34 }}
          onClick={() => void loadJobs()}
        >
          <RefreshCw size={15} />
        </button>
      </div>

      {loading && jobs.length === 0 ? (
        <div className="empty-state">
          <p>Lade Routinen vom Hermes-Server…</p>
        </div>
      ) : filteredJobs.length === 0 ? (
        <div className="empty-state">
          <CalendarClock size={30} style={{ color: "var(--accent-primary)" }} />
          <h3>Keine Routinen vorhanden</h3>
          <p>
            Für diesen Filter sind aktuell keine geplanten Hermes-Aufgaben hinterlegt.
          </p>
        </div>
      ) : (
        <div className="routine-list">
          {filteredJobs.map((job) => {
            const pName = jobProfileName(job);
            const vis = getProfileAvatarByName(pName, profiles);
            const isPaused = isJobPaused(job);
            const busy = busyJobId === job.id;
            const next = isPaused ? "" : formatUpcoming(job.next_run_at);
            const used = usageOf(job);
            const line = usageLine(used) || (job.no_agent ? "Läuft ohne KI (nur Skript)" : "");
            const isTop = topConsumerKey === `${pName}:${(job.name || "").trim()}`;
            return (
              <div key={`${pName}:${job.id}`} className={`routine-row${isPaused ? " paused" : ""}`}>
                <button type="button" className="routine-row-main" onClick={() => void openDetail(job)}>
                  <BotAvatar visual={vis} imageUrl={avatars[pName]} size="xs" showStatus={false} />
                  <span className="routine-row-text">
                    <span className="routine-row-name">{job.name?.trim() || `Routine ${job.id.slice(0, 8)}`}</span>
                    <span className="routine-row-sub">
                      {formatSchedule(job)}
                      {next ? ` · nächster ${next}` : ""}
                      {profileFilter === "all" ? ` · ${vis.label}` : ""}
                    </span>
                    {line && (
                      <span className={`routine-row-usage${isTop ? " top" : ""}`}>
                        {isTop ? "Größter Verbraucher · " : ""}
                        {line}
                      </span>
                    )}
                    {job.last_error && (
                      <span className="routine-row-err">
                        <AlertCircle size={12} /> Letzter Lauf mit Fehler
                      </span>
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!isPaused}
                  aria-label={`${job.name || "Routine"} ${isPaused ? "einschalten" : "pausieren"}`}
                  disabled={busy}
                  className={`push-toggle-switch ${isPaused ? "" : "on"}`}
                  onClick={() => (isPaused ? setPendingAction({ kind: "resume", job }) : void handlePause(job))}
                >
                  <span className="push-toggle-knob" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <Sheet open={Boolean(detailJob)} onClose={() => setDetailJob(null)}>
        {detailJob && (
          <>
            <div className="sheet-header">
              <h2 className="sheet-title">{detailJob.name || detailJob.id}</h2>
              <button
                type="button"
                className="icon-btn ghost"
                aria-label="Schließen"
                onClick={() => setDetailJob(null)}
              >
                <X size={20} />
              </button>
            </div>

            <div className="routine-facts">
              <div>
                <span>Wann</span>
                {formatSchedule(detailJob)}
              </div>
              <div>
                <span>Bot</span>
                {getProfileAvatarByName(jobProfileName(detailJob), profiles).label}
              </div>
              <div>
                <span>Status</span>
                {isJobPaused(detailJob)
                  ? "Pausiert"
                  : `Aktiv${detailJob.next_run_at ? ` · nächster Lauf ${formatUpcoming(detailJob.next_run_at)}` : ""}`}
              </div>
              {detailJob.last_run_at && (
                <div>
                  <span>Zuletzt</span>
                  {formatRelativeTime(detailJob.last_run_at)}
                </div>
              )}
              <div>
                <span>Ergebnis</span>
                {deliverText(detailJob.deliver)}
              </div>
              {(() => {
                const u = usageOf(detailJob);
                if (!u || u.runs === 0) return null;
                const empty = emptyRunShare(u);
                return (
                  <div>
                    <span>7 Tage</span>
                    {`${u.runs} Läufe`}
                    {u.skipped > 0 ? ` · ${u.skipped} übersprungen (keine Änderung)` : ""}
                    {empty !== null ? ` · ${empty} % ohne Ergebnis` : ""}
                    {` · ${formatTokens(u.tokens)} Token`}
                  </div>
                );
              })()}
            </div>

            {detailJob.last_error && (
              <div className="notice err" style={{ marginBottom: 12, padding: "8px 10px" }}>
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{detailJob.last_error}</span>
              </div>
            )}

            <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
              {isJobPaused(detailJob) ? (
                <button
                  type="button"
                  className="btn sm full"
                  disabled={busyJobId === detailJob.id}
                  onClick={() => setPendingAction({ kind: "resume", job: detailJob })}
                >
                  <Play size={14} /> Einschalten…
                </button>
              ) : (
                <button
                  type="button"
                  className="btn sm full"
                  disabled={busyJobId === detailJob.id}
                  onClick={() => {
                    void handlePause(detailJob);
                    setDetailJob(null);
                  }}
                >
                  <Pause size={14} /> Pausieren
                </button>
              )}
              <button
                type="button"
                className="btn sm full"
                disabled={busyJobId === detailJob.id}
                onClick={() => setPendingAction({ kind: "trigger", job: detailJob })}
              >
                <Zap size={14} /> Jetzt testen…
              </button>
            </div>

            {detailJob.prompt && (
              <div className="card" style={{ marginBottom: 14 }}>
                <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-muted)", marginBottom: 6, textTransform: "uppercase" }}>
                  Aufgabe / Prompt
                </div>
                <div style={{ fontSize: "0.86rem", color: "var(--text-secondary)", whiteSpace: "pre-wrap", lineHeight: 1.5 }}>
                  {detailJob.prompt}
                </div>
              </div>
            )}

            <div className="section-header">
              <h3 className="section-title">Letzte Ausführungen</h3>
            </div>
            {loadingRuns ? (
              <p style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>Lade Verlauf…</p>
            ) : runs.length === 0 ? (
              <div className="empty-state" style={{ padding: "20px 14px" }}>
                <p style={{ margin: 0 }}>Bisher keine protokollierten Läufe in Hermes.</p>
              </div>
            ) : (
              <div className="card-stack">
                {runs.map((run, idx) => (
                  <div key={run.id || run.run_id || idx} className="card" style={{ padding: 10 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem" }}>
                      <strong>{run.status || run.outcome || "Lauf"}</strong>
                      <span style={{ color: "var(--text-muted)" }}>
                        {formatRelativeTime(run.started_at || run.completed_at)}
                      </span>
                    </div>
                    {(run.error || run.summary) && (
                      <div style={{ marginTop: 6, fontSize: "0.8rem", color: run.error ? "var(--status-err)" : "var(--text-secondary)" }}>
                        {run.error || run.summary}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </Sheet>

      <ConfirmSheet
        open={Boolean(pendingAction)}
        title={
          pendingAction?.kind === "resume"
            ? "Routine wirklich aktivieren?"
            : "Routine jetzt einmalig ausführen?"
        }
        description={
          pendingAction?.kind === "resume"
            ? `„${pendingAction.job.name || pendingAction.job.id}“ (${formatSchedule(pendingAction.job)}) wird auf dem produktiven Hermes-Server scharfgeschaltet.`
            : `„${pendingAction?.job.name || pendingAction?.job.id}“ wird sofort einmalig auf dem Hermes-Server ausgeführt.`
        }
        warning="Prüfe vorher im Tab „E-Mail“, ob Zugangsdaten und Zustellung vollständig verifiziert sind. Aktive Routinen können echte Nachrichten oder Benachrichtigungen auslösen."
        confirmLabel={
          pendingAction?.kind === "resume" ? "Ja, aktivieren" : "Ja, einmalig starten"
        }
        busy={Boolean(busyJobId)}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => void handleConfirmedAction()}
      />
    </div>
  );
};
