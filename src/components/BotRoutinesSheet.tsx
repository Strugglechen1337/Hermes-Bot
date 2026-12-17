import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CalendarClock, Clock, Plus, RefreshCw, X } from "lucide-react";
import type { HermesCronJob, HermesModelOptionProvider } from "../../shared/types";
import {
  createCronJob,
  fetchCronJobs,
  fetchModelOptions,
  pauseCronJob,
  resumeCronJob,
  updateCronJob,
} from "../lib/hermesApi";
import {
  classifyRoutineJobModel,
  recommendRoutineModelTier,
  resolveRoutineModelChoices,
  ROUTINE_SCHEDULE_PRESETS,
  type RoutineModelChoice,
  type RoutineModelTier,
} from "../lib/routineModel";
import { humanSchedule } from "../lib/scheduleText";
import { ConfirmSheet } from "./ConfirmSheet";
import { RoutineModelPicker } from "./RoutineModelPicker";
import { Sheet } from "./Sheet";

interface BotRoutinesSheetProps {
  open: boolean;
  profileName: string;
  botLabel: string;
  onClose: () => void;
}

function formatSchedule(job: HermesCronJob): string {
  return (
    job.schedule_display ||
    job.schedule?.display ||
    job.schedule?.expr ||
    job.schedule?.run_at ||
    "Zeitplan nicht angegeben"
  );
}

export const BotRoutinesSheet: React.FC<BotRoutinesSheetProps> = ({
  open,
  profileName,
  botLabel,
  onClose,
}) => {
  const [jobs, setJobs] = useState<HermesCronJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmEnableJob, setConfirmEnableJob] = useState<HermesCronJob | null>(null);
  const [modelProviders, setModelProviders] = useState<HermesModelOptionProvider[]>([]);
  const [editingModelJob, setEditingModelJob] = useState<HermesCronJob | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createSchedule, setCreateSchedule] = useState("0 8 * * *");
  const [createPrompt, setCreatePrompt] = useState("");
  const [createTier, setCreateTier] = useState<RoutineModelTier>("fast");
  const [createTierManual, setCreateTierManual] = useState(false);
  const [creating, setCreating] = useState(false);

  const modelChoices = useMemo(() => resolveRoutineModelChoices(modelProviders), [modelProviders]);
  const createRec = useMemo(
    () => recommendRoutineModelTier({ name: createName, prompt: createPrompt, schedule: createSchedule }),
    [createName, createPrompt, createSchedule]
  );

  useEffect(() => {
    if (!createTierManual) setCreateTier(createRec.tier);
  }, [createRec.tier, createTierManual]);

  useEffect(() => {
    if (!open) return;
    void fetchModelOptions("default")
      .then((res) => {
        if (Array.isArray(res?.providers)) setModelProviders(res.providers);
      })
      .catch(() => undefined);
  }, [open]);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchCronJobs(profileName);
      setJobs(list);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Routinen konnten nicht geladen werden."
      );
    } finally {
      setLoading(false);
    }
  }, [profileName]);

  useEffect(() => {
    if (open) {
      void loadJobs();
    }
  }, [open, loadJobs]);

  const isJobActive = (job: HermesCronJob) => job.enabled !== false && job.state !== "paused";

  async function handleToggle(job: HermesCronJob) {
    if (busyJobId) return;
    if (isJobActive(job)) {
      // Pausing is immediately safe
      setBusyJobId(job.id);
      setError(null);
      try {
        await pauseCronJob(job.id, profileName);
        setJobs((prev) =>
          prev.map((j) => (j.id === job.id ? { ...j, enabled: false, state: "paused" } : j))
        );
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Routine konnte nicht pausiert werden."
        );
      } finally {
        setBusyJobId(null);
      }
    } else {
      // Activating a paused routine requires explicit confirmation
      setConfirmEnableJob(job);
    }
  }

  async function handleConfirmEnable() {
    if (!confirmEnableJob) return;
    const job = confirmEnableJob;
    setConfirmEnableJob(null);
    setBusyJobId(job.id);
    setError(null);
    try {
      await resumeCronJob(job.id, profileName);
      setJobs((prev) =>
        prev.map((j) => (j.id === job.id ? { ...j, enabled: true, state: "scheduled" } : j))
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Routine konnte nicht aktiviert werden."
      );
    } finally {
      setBusyJobId(null);
    }
  }

  async function handleSelectJobModel(job: HermesCronJob, choice: RoutineModelChoice) {
    if (busyJobId) return;
    setBusyJobId(job.id);
    setError(null);
    try {
      const updated = await updateCronJob(
        job.id,
        { model: choice.model, provider: choice.provider },
        profileName
      );
      setJobs((prev) =>
        prev.map((j) =>
          j.id === job.id ? { ...j, model: updated?.model ?? choice.model, provider: updated?.provider ?? choice.provider } : j
        )
      );
      setEditingModelJob(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Modell konnte nicht geändert werden.");
    } finally {
      setBusyJobId(null);
    }
  }

  async function handleCreateForBot(e: React.FormEvent) {
    e.preventDefault();
    if (creating || !createName.trim() || !createSchedule.trim() || !createPrompt.trim()) {
      setError("Bitte Name, Zeitplan und Aufgabe ausfüllen.");
      return;
    }
    const choice = modelChoices.find((c) => c.tier === createTier) || modelChoices[0];
    setCreating(true);
    setError(null);
    try {
      await createCronJob(
        {
          name: createName.trim(),
          prompt: createPrompt.trim(),
          schedule: createSchedule.trim(),
          deliver: "origin",
          paused: true,
          model: choice.model,
          provider: choice.provider,
        },
        profileName
      );
      setShowCreate(false);
      setCreateName("");
      setCreatePrompt("");
      setCreateTier("fast");
      setCreateTierManual(false);
      await loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Routine konnte nicht angelegt werden.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <>
      <Sheet open={open} onClose={onClose}>
        <div className="sheet-header">
          <h2 className="sheet-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <CalendarClock size={18} />
            Routinen · {botLabel}
          </h2>
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <button
              type="button"
              className="btn sm primary"
              onClick={() => {
                setError(null);
                setEditingModelJob(null);
                setShowCreate((v) => !v);
              }}
            >
              <Plus size={14} /> Neu
            </button>
            <button
              type="button"
              className="icon-btn ghost"
              aria-label="Routinen aktualisieren"
              disabled={loading}
              onClick={() => void loadJobs()}
            >
              <RefreshCw size={16} />
            </button>
            <button
              type="button"
              className="icon-btn ghost"
              aria-label="Schließen"
              onClick={onClose}
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {error && (
          <div className="notice err" style={{ marginBottom: 12 }}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        {showCreate && (
          <form onSubmit={(e) => void handleCreateForBot(e)} className="routine-create-form" style={{ marginBottom: 14 }}>
            <label className="routine-field">
              <span className="routine-field-label">Name</span>
              <input
                type="text"
                className="input"
                placeholder="z. B. Morgen-Check"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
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
                recommendedTier={createRec.tier}
                recommendedReason={createRec.reason}
                disabled={creating}
                onSelect={(c) => {
                  setCreateTierManual(true);
                  setCreateTier(c.tier);
                }}
              />
            </div>
            <label className="routine-field">
              <span className="routine-field-label">Aufgabe / Prompt</span>
              <textarea
                className="input"
                rows={3}
                placeholder={`Was soll ${botLabel} ausführen?`}
                value={createPrompt}
                onChange={(e) => setCreatePrompt(e.target.value)}
              />
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn full ghost" disabled={creating} onClick={() => setShowCreate(false)}>
                Abbrechen
              </button>
              <button type="submit" className="btn full primary" disabled={creating}>
                {creating ? "Wird angelegt…" : "Pausiert anlegen"}
              </button>
            </div>
          </form>
        )}

        {editingModelJob && (
          <div className="routine-model-section" style={{ marginBottom: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <span className="routine-model-section-label" style={{ marginBottom: 0 }}>
                Modell für „{editingModelJob.name || editingModelJob.id}“
              </span>
              <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={() => setEditingModelJob(null)}>
                <X size={15} />
              </button>
            </div>
            <RoutineModelPicker
              choices={modelChoices}
              selectedTier={(() => {
                const t = classifyRoutineJobModel(editingModelJob).tier;
                return t === "script" ? "bot" : t;
              })()}
              recommendedTier={
                recommendRoutineModelTier({
                  name: editingModelJob.name,
                  prompt: editingModelJob.prompt,
                  schedule: formatSchedule(editingModelJob),
                }).tier
              }
              recommendedReason={
                recommendRoutineModelTier({
                  name: editingModelJob.name,
                  prompt: editingModelJob.prompt,
                  schedule: formatSchedule(editingModelJob),
                }).reason
              }
              disabled={busyJobId === editingModelJob.id}
              onSelect={(c) => void handleSelectJobModel(editingModelJob, c)}
            />
          </div>
        )}

        {loading && jobs.length === 0 ? (
          <div className="empty-state" style={{ padding: "28px 12px" }}>
            <div className="spinner" />
          </div>
        ) : jobs.length === 0 ? (
          <div className="empty-state" style={{ padding: "28px 12px" }}>
            <CalendarClock size={28} style={{ opacity: 0.4, marginBottom: 8 }} />
            <div style={{ fontWeight: 600, marginBottom: 4 }}>Keine Routinen vorhanden</div>
            <div style={{ fontSize: "0.84rem", color: "var(--text-secondary)" }}>
              Für {botLabel} sind aktuell keine Zeitpläne oder Automatisierungen eingerichtet.
            </div>
          </div>
        ) : (
          <div className="routine-toggle-list" role="list" aria-label={`Routinen von ${botLabel}`}>
            {jobs.map((job) => {
              const title = job.name || job.id;
              const isBusy = busyJobId === job.id;
              const active = isJobActive(job);
              const modelMeta = classifyRoutineJobModel(job);
              return (
                <div key={job.id} className="routine-toggle-row" role="listitem">
                  <div className="routine-toggle-icon" aria-hidden="true">
                    <Clock size={16} />
                  </div>
                  <div className="routine-toggle-meta">
                    <div className="routine-toggle-title" style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <span>{title}</span>
                      {!job.no_agent && (
                        <button
                          type="button"
                          className={`routine-model-badge tier-${modelMeta.tier} clickable`}
                          title="Modell für diese Routine wählen"
                          onClick={() => {
                            setShowCreate(false);
                            setEditingModelJob((prev) => (prev?.id === job.id ? null : job));
                          }}
                        >
                          {modelMeta.badge}
                        </button>
                      )}
                    </div>
                    <div className="routine-toggle-sub">
                      {formatSchedule(job)} · {active ? "Aktiv" : "Pausiert"}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={active}
                    aria-label={`${title} ${active ? "pausieren" : "aktivieren"}`}
                    disabled={isBusy}
                    className={`hp-switch${active ? " on" : ""}`}
                    onClick={() => void handleToggle(job)}
                  >
                    <span className="hp-switch-thumb" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </Sheet>

      <ConfirmSheet
        open={Boolean(confirmEnableJob)}
        title="Routine aktivieren?"
        description={
          confirmEnableJob
            ? `„${confirmEnableJob.name || confirmEnableJob.id}“ (${formatSchedule(confirmEnableJob)}) wird für ${botLabel} auf dem produktiven Hermes-Server aktiviert.`
            : ""
        }
        warning="Aktive Routinen werden nach Zeitplan ausgeführt und können echte Meldungen oder Aktionen auslösen."
        confirmLabel="Ja, aktivieren"
        onConfirm={() => void handleConfirmEnable()}
        onCancel={() => setConfirmEnableJob(null)}
      />
    </>
  );
};
