import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import type { HermesCronJob, HermesCronRun, HermesModelOptionProvider, HermesProfile } from "../../shared/types";
import { getProfileAvatarByName } from "../lib/botTheme";
import { formatRelativeTime, formatUpcoming, toTimestampMs } from "../lib/format";
import { humanSchedule } from "../lib/scheduleText";
import {
  createCronJob,
  fetchCronJobRuns,
  fetchCronJobs,
  fetchModelOptions,
  pauseCronJob,
  resumeCronJob,
  triggerCronJob,
  updateCronJob,
} from "../lib/hermesApi";
import {
  buildRoutineRecommendations,
  classifyRoutineJobModel,
  rawRoutineSchedule,
  recommendRoutineModelTier,
  resolveRoutineModelChoices,
  ROUTINE_SCHEDULE_PRESETS,
  type RoutineModelChoice,
  type RoutineModelTier,
} from "../lib/routineModel";
import { emptyRunShare, formatTokens, totalRoutineTokens, usageLine, type RoutineUsageByBot } from "../lib/routineUsage";
import { BotAvatar } from "./BotAvatar";
import { ConfirmSheet } from "./ConfirmSheet";
import { RoutineModelPicker } from "./RoutineModelPicker";
import { Sheet } from "./Sheet";

interface RoutinesViewProps {
  initialSearch?: string;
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

export const RoutinesView: React.FC<RoutinesViewProps> = ({ profiles, avatars = {}, initialSearch = "" }) => {
  const [term, setTerm] = useState(initialSearch);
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
  const [modelProviders, setModelProviders] = useState<HermesModelOptionProvider[]>([]);
  const [updatingModelJobId, setUpdatingModelJobId] = useState<string | null>(null);

  // "Neue Routine" sheet state (always opens with the 3-tier model selector)
  const [showCreateSheet, setShowCreateSheet] = useState(false);
  const [createProfile, setCreateProfile] = useState<string>("");
  const [createName, setCreateName] = useState("");
  const [createSchedule, setCreateSchedule] = useState("0 8 * * *");
  const [createPrompt, setCreatePrompt] = useState("");
  const [createDeliver, setCreateDeliver] = useState<"origin" | "local">("origin");
  const [createTier, setCreateTier] = useState<RoutineModelTier>("fast");
  const [createTierManual, setCreateTierManual] = useState(false);
  const [creatingRoutine, setCreatingRoutine] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [showRecSheet, setShowRecSheet] = useState(false);
  const [applyingAllRecs, setApplyingAllRecs] = useState(false);

  const modelChoices = useMemo(() => resolveRoutineModelChoices(modelProviders), [modelProviders]);

  const createRecommendation = useMemo(
    () =>
      recommendRoutineModelTier({
        name: createName,
        prompt: createPrompt,
        schedule: createSchedule,
      }),
    [createName, createPrompt, createSchedule]
  );

  useEffect(() => {
    if (!createTierManual) {
      setCreateTier(createRecommendation.tier);
    }
  }, [createRecommendation.tier, createTierManual]);

  useEffect(() => {
    void fetchModelOptions("default")
      .then((res) => {
        if (Array.isArray(res?.providers)) setModelProviders(res.providers);
      })
      .catch(() => undefined);
  }, []);

  // Only show routines for visible/allowed profiles (never leak PIN-locked Private Vault or hidden bots)
  const allowedProfileSet = useMemo(() => {
    return new Set(profiles.map((p) => p.name));
  }, [profiles]);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rawList = await fetchCronJobs("all");
      const list = rawList.filter((j) => allowedProfileSet.has(jobProfileName(j)));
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
    return list.filter(j => [j.name, jobProfileName(j)].join(" ").toLowerCase().includes(term.trim().toLowerCase())).sort((a, b) => {
      const pa = isJobPaused(a) ? 1 : 0;
      const pb = isJobPaused(b) ? 1 : 0;
      if (pa !== pb) return pa - pb;
      if (!pa) return (toTimestampMs(a.next_run_at) ?? Infinity) - (toTimestampMs(b.next_run_at) ?? Infinity);
      return (a.name || "").localeCompare(b.name || "", "de");
    });
  }, [jobs, profileFilter, term]);

  const usageOf = useCallback(
    (job: HermesCronJob) => (job.name ? usage[jobProfileName(job)]?.[job.name.trim()] : undefined),
    [usage]
  );
  const recommendations = useMemo(
    () => buildRoutineRecommendations(filteredJobs, modelChoices, jobProfileName, usageOf),
    [filteredJobs, modelChoices, usageOf]
  );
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

  function openCreateRoutineSheet() {
    const defaultBot =
      profileFilter !== "all"
        ? profileFilter
        : profiles.find((p) => p.name === "nova-chief")?.name || profiles[0]?.name || "default";
    setCreateProfile(defaultBot);
    setCreateName("");
    setCreateSchedule("0 8 * * *");
    setCreatePrompt("");
    setCreateDeliver("origin");
    setCreateTier("fast");
    setCreateTierManual(false);
    setCreateError(null);
    setShowCreateSheet(true);
  }

  async function handleApplyAllRecommendations() {
    if (applyingAllRecs || recommendations.length === 0) return;
    setApplyingAllRecs(true);
    setError(null);
    setFeedback(null);
    let okCount = 0;
    try {
      for (const item of recommendations) {
        await updateCronJob(
          item.job.id,
          { model: item.recommendedChoice.model, provider: item.recommendedChoice.provider },
          item.profileName
        );
        okCount++;
      }
      setShowRecSheet(false);
      setFeedback(
        `${okCount} ${okCount === 1 ? "Routine wurde" : "Routinen wurden"} auf das empfohlene Modell umgestellt.`
      );
      await loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nicht alle Empfehlungen konnten übernommen werden.");
      await loadJobs();
    } finally {
      setApplyingAllRecs(false);
    }
  }

  async function handleCreateRoutine(e: React.FormEvent) {
    e.preventDefault();
    if (creatingRoutine) return;
    if (!createName.trim()) {
      setCreateError("Bitte gib einen Namen für die Routine ein.");
      return;
    }
    if (!createSchedule.trim()) {
      setCreateError("Bitte wähle oder gib einen Zeitplan ein.");
      return;
    }
    if (!createPrompt.trim()) {
      setCreateError("Bitte beschreibe kurz, was der Bot tun soll.");
      return;
    }
    const choice = modelChoices.find((c) => c.tier === createTier) || modelChoices[0];
    setCreatingRoutine(true);
    setCreateError(null);
    try {
      await createCronJob(
        {
          name: createName.trim(),
          prompt: createPrompt.trim(),
          schedule: createSchedule.trim(),
          deliver: createDeliver,
          paused: true,
          model: choice.model,
          provider: choice.provider,
        },
        createProfile || "default"
      );
      setShowCreateSheet(false);
      setFeedback(
        `Routine „${createName.trim()}“ (${choice.badge}) wurde pausiert angelegt – schalte sie per Schalter ein, sobald sie bereit ist.`
      );
      await loadJobs();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Routine konnte nicht angelegt werden.");
    } finally {
      setCreatingRoutine(false);
    }
  }

  async function handleChangeJobModel(job: HermesCronJob, choice: RoutineModelChoice) {
    if (updatingModelJobId) return;
    setUpdatingModelJobId(job.id);
    setError(null);
    setFeedback(null);
    try {
      const updated = await updateCronJob(
        job.id,
        { model: choice.model, provider: choice.provider },
        jobProfileName(job)
      );
      setJobs((prev) =>
        prev.map((j) =>
          j.id === job.id ? { ...j, model: updated?.model ?? choice.model, provider: updated?.provider ?? choice.provider } : j
        )
      );
      setDetailJob((prev) =>
        prev && prev.id === job.id
          ? { ...prev, model: updated?.model ?? choice.model, provider: updated?.provider ?? choice.provider }
          : prev
      );
      setFeedback(`Modell für „${job.name || job.id}“ auf ${choice.title} umgestellt.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Modell konnte nicht geändert werden.");
    } finally {
      setUpdatingModelJobId(null);
    }
  }

  return (
    <div className="routines-view">
      {(term || jobs.length > 3) && <input className="input work-search" type="search" aria-label="Routinen durchsuchen" placeholder="Routine oder Bot suchen" value={term} onChange={e => setTerm(e.target.value)} />}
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
        <details className="routine-filter">
          <summary>Bot filtern · {profileFilter === "all" ? "Alle" : getProfileAvatarByName(profileFilter, profiles).label}</summary>
          <div className="chip-row">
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
        </details>
      )}

      {weekTokens > 0 && (
        <p className="routine-week-total">
          Letzte 7 Tage: <strong>{formatTokens(weekTokens)} Token</strong> durch Routinen
        </p>
      )}

      {!term.trim() && recommendations.length > 0 && (
        <button
          type="button"
          className="routine-analysis-banner"
          onClick={() => setShowRecSheet(true)}
        >
          <span className="routine-analysis-icon" aria-hidden="true">
            <Sparkles size={16} />
          </span>
          <span className="routine-analysis-text">
            <strong>
              {recommendations.length}{" "}
              {recommendations.length === 1 ? "Modell-Empfehlung" : "Modell-Empfehlungen"}
            </strong>
            <span>Routinen analysiert – Empfehlung übernehmen oder selbst wählen</span>
          </span>
          <ArrowRight size={15} style={{ flexShrink: 0, color: "var(--text-muted)" }} />
        </button>
      )}

      <div className="section-header">
        <h2 className="section-title">Routinen ({filteredJobs.length})</h2>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            className="btn sm primary"
            onClick={openCreateRoutineSheet}
          >
            <Plus size={14} /> Neu
          </button>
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
            const modelMeta = classifyRoutineJobModel(job);
            return (
              <div key={`${pName}:${job.id}`} className={`routine-row${isPaused ? " paused" : ""}`}>
                <button type="button" className="routine-row-main" onClick={() => void openDetail(job)}>
                  <BotAvatar visual={vis} imageUrl={avatars[pName]} size="xs" showStatus={false} />
                  <span className="routine-row-text">
                    <span className="routine-row-head">
                      <span className="routine-row-name">{job.name?.trim() || `Routine ${job.id.slice(0, 8)}`}</span>
                      <span className={`routine-model-badge tier-${modelMeta.tier}`}>{modelMeta.badge}</span>
                    </span>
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

            {!detailJob.no_agent && (() => {
              const detailRec = recommendRoutineModelTier({
                name: detailJob.name,
                prompt: detailJob.prompt,
                schedule: rawRoutineSchedule(detailJob),
                usage: usageOf(detailJob),
              });
              const curTier = classifyRoutineJobModel(detailJob).tier;
              return (
                <div className="routine-model-section">
                  <div className="routine-model-section-label">Modell für diese Routine</div>
                  <RoutineModelPicker
                    choices={modelChoices}
                    selectedTier={curTier === "script" ? "bot" : curTier}
                    recommendedTier={detailRec.tier}
                    recommendedReason={detailRec.reason}
                    botLiveModel={profiles.find((p) => p.name === jobProfileName(detailJob))?.model}
                    disabled={updatingModelJobId === detailJob.id}
                    onSelect={(choice) => void handleChangeJobModel(detailJob, choice)}
                  />
                </div>
              );
            })()}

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

      <Sheet open={showCreateSheet} onClose={() => !creatingRoutine && setShowCreateSheet(false)}>
        <div className="sheet-header">
          <h2 className="sheet-title">Neue Routine</h2>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Schließen"
            disabled={creatingRoutine}
            onClick={() => setShowCreateSheet(false)}
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={(e) => void handleCreateRoutine(e)} className="routine-create-form">
          {createError && (
            <div className="notice err" style={{ marginBottom: 10 }}>
              <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{createError}</span>
            </div>
          )}

          <label className="routine-field">
            <span className="routine-field-label">Bot</span>
            <select
              className="input"
              value={createProfile}
              onChange={(e) => setCreateProfile(e.target.value)}
            >
              {profiles.map((p) => (
                <option key={p.name} value={p.name}>
                  {getProfileAvatarByName(p.name, profiles).label} ({p.name})
                </option>
              ))}
            </select>
          </label>

          <label className="routine-field">
            <span className="routine-field-label">Name</span>
            <input
              type="text"
              className="input"
              placeholder="z. B. Morgen-Check oder Paket-Wächter"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              maxLength={80}
            />
          </label>

          <div className="routine-field">
            <span className="routine-field-label">Zeitplan</span>
            <div className="chip-row" style={{ marginBottom: 6 }}>
              {ROUTINE_SCHEDULE_PRESETS.map((preset) => (
                <button
                  key={preset.expr}
                  type="button"
                  className={`chip ${createSchedule === preset.expr ? "selected" : ""}`}
                  onClick={() => setCreateSchedule(preset.expr)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              className="input"
              placeholder="z. B. 0 8 * * * oder every 30m"
              value={createSchedule}
              onChange={(e) => setCreateSchedule(e.target.value)}
            />
            {createSchedule.trim() && (
              <span className="routine-field-hint">Vorschau: {humanSchedule(createSchedule)}</span>
            )}
          </div>

          <div className="routine-field">
            <span className="routine-field-label">Modell für diese Routine</span>
            <RoutineModelPicker
              choices={modelChoices}
              selectedTier={createTier}
              recommendedTier={createRecommendation.tier}
              recommendedReason={createRecommendation.reason}
              botLiveModel={profiles.find((p) => p.name === createProfile)?.model}
              disabled={creatingRoutine}
              onSelect={(choice) => {
                setCreateTierManual(true);
                setCreateTier(choice.tier);
              }}
            />
          </div>

          <label className="routine-field">
            <span className="routine-field-label">Aufgabe / Prompt</span>
            <textarea
              className="input"
              rows={3}
              placeholder="Was soll der Bot bei jedem Durchlauf genau prüfen oder erledigen?"
              value={createPrompt}
              onChange={(e) => setCreatePrompt(e.target.value)}
            />
          </label>

          <label className="routine-field">
            <span className="routine-field-label">Ergebnis zustellen</span>
            <select
              className="input"
              value={createDeliver}
              onChange={(e) => setCreateDeliver(e.target.value === "local" ? "local" : "origin")}
            >
              <option value="origin">In den Chat des Bots</option>
              <option value="local">Nur speichern (ohne Nachricht)</option>
            </select>
          </label>

          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button
              type="button"
              className="btn full ghost"
              disabled={creatingRoutine}
              onClick={() => setShowCreateSheet(false)}
            >
              Abbrechen
            </button>
            <button
              type="submit"
              className="btn full primary"
              disabled={creatingRoutine}
            >
              {creatingRoutine ? "Wird angelegt…" : "Pausiert anlegen"}
            </button>
          </div>
        </form>
      </Sheet>

      <Sheet open={showRecSheet} onClose={() => !applyingAllRecs && setShowRecSheet(false)}>
        <div className="sheet-header">
          <h2 className="sheet-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Sparkles size={18} style={{ color: "var(--accent)" }} />
            Modell-Empfehlungen ({recommendations.length})
          </h2>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Schließen"
            disabled={applyingAllRecs}
            onClick={() => setShowRecSheet(false)}
          >
            <X size={20} />
          </button>
        </div>

        <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: 0, marginBottom: 12 }}>
          Analyse nach Aufgabe, Häufigkeit und 7-Tage-Verbrauch. Du kannst jeder Empfehlung mit einem Tip folgen oder pro Routine selbst ein Modell wählen – die Live-Chat-Modelle deiner Bots bleiben unverändert.
        </p>

        {recommendations.length > 1 && (
          <button
            type="button"
            className="btn full primary"
            style={{ marginBottom: 14 }}
            disabled={applyingAllRecs || Boolean(updatingModelJobId)}
            onClick={() => void handleApplyAllRecommendations()}
          >
            <Sparkles size={15} />{" "}
            {applyingAllRecs ? "Wird angewendet…" : `Alle ${recommendations.length} Empfehlungen übernehmen`}
          </button>
        )}

        {recommendations.length === 0 ? (
          <div className="empty-state" style={{ padding: "24px 12px" }}>
            <CheckCircle2 size={28} style={{ color: "var(--status-ok)", marginBottom: 6 }} />
            <p style={{ margin: 0 }}>Alle Routinen nutzen bereits ihr empfohlenes Modell.</p>
          </div>
        ) : (
          <div className="routine-rec-list">
            {recommendations.map((item) => {
              const vis = getProfileAvatarByName(item.profileName, profiles);
              const busy = applyingAllRecs || updatingModelJobId === item.job.id;
              return (
                <div key={`${item.profileName}:${item.job.id}`} className="routine-rec-card">
                  <div className="routine-rec-card-head">
                    <div className="routine-rec-card-title-wrap">
                      <span className="routine-rec-card-title">{item.job.name || item.job.id}</span>
                      <span className="routine-rec-card-sub">
                        {vis.label} · {formatSchedule(item.job)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn sm primary"
                      disabled={busy}
                      onClick={() => void handleChangeJobModel(item.job, item.recommendedChoice)}
                    >
                      {updatingModelJobId === item.job.id ? "…" : `→ ${item.recommendedChoice.badge}`}
                    </button>
                  </div>
                  <div className="routine-rec-card-reason">{item.recommended.reason}</div>
                  <div className="routine-rec-override-row" role="group" aria-label="Selbst wählen">
                    <span className="routine-rec-override-label">Selbst wählen:</span>
                    {modelChoices.map((choice) => {
                      const isCur = item.currentTier === choice.tier;
                      const isRec = item.recommended.tier === choice.tier;
                      return (
                        <button
                          key={choice.tier}
                          type="button"
                          disabled={busy || isCur}
                          className={`routine-rec-mini-btn${isCur ? " current" : ""}${isRec ? " recommended" : ""}`}
                          onClick={() => void handleChangeJobModel(item.job, choice)}
                        >
                          {choice.badge}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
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
