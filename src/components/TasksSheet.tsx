import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, CheckCircle2, Loader2, X } from "lucide-react";
import type { HermesCronJob, HermesProfile } from "../../shared/types";
import { getBotVisual } from "../lib/botTheme";
import { formatRelativeTime, toTimestampMs } from "../lib/format";
import { fetchCronJobs } from "../lib/hermesApi";
import { useBotActivity } from "../lib/useBotActivity";
import { workLabel } from "../lib/liveActivity";
import { resolveHandoffTarget } from "../lib/botHandoff";
import { BotAvatar } from "./BotAvatar";
import { Sheet } from "./Sheet";

interface TasksSheetProps {
  open: boolean;
  onClose: () => void;
  profiles: HermesProfile[];
  avatars: Record<string, string | null | undefined>;
  onOpenBot: (profileName: string) => void;
}

function jobBot(job: HermesCronJob): string {
  return (job.profile_name || job.profile || "default").toString();
}

function formatUpcoming(value: string | number | null | undefined): string {
  const ms = toTimestampMs(value);
  if (ms === null) return "";
  const date = new Date(ms);
  const time = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" }).format(date);
  if (ms - Date.now() < 0) return "fällig";
  if (new Date().toDateString() === date.toDateString()) return `heute ${time}`;
  const tomorrow = new Date(Date.now() + 86_400_000);
  if (tomorrow.toDateString() === date.toDateString()) return `morgen ${time}`;
  return `${new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" }).format(date)} ${time}`;
}

/** Everything the bots do in one place: working right now, next routines, last runs. */
export const TasksSheet: React.FC<TasksSheetProps> = ({ open, onClose, profiles, avatars, onOpenBot }) => {
  const [jobs, setJobs] = useState<HermesCronJob[] | null>(null);
  const [error, setError] = useState(false);
  const names = useMemo(() => profiles.map((p) => p.name), [profiles]);
  const activity = useBotActivity(names, 4000, open);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(false);
    void fetchCronJobs("all")
      .then((list) => {
        if (!cancelled) setJobs(list);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const byName = useMemo(() => new Map(profiles.map((p) => [p.name, p])), [profiles]);
  // Only jobs of bots that are visible here (private/hidden bots are not in `profiles`).
  const visibleJobs = useMemo(() => (jobs || []).filter((j) => byName.has(jobBot(j))), [jobs, byName]);
  const working = profiles.filter((p) => activity[p.name]?.working);
  const upcoming = useMemo(
    () =>
      visibleJobs
        .filter((j) => j.enabled && toTimestampMs(j.next_run_at) !== null)
        .sort((a, b) => (toTimestampMs(a.next_run_at) ?? 0) - (toTimestampMs(b.next_run_at) ?? 0))
        .slice(0, 6),
    [visibleJobs]
  );
  const recent = useMemo(
    () =>
      visibleJobs
        .filter((j) => toTimestampMs(j.last_run_at) !== null)
        .sort((a, b) => (toTimestampMs(b.last_run_at) ?? 0) - (toTimestampMs(a.last_run_at) ?? 0))
        .slice(0, 6),
    [visibleJobs]
  );

  const row = (job: HermesCronJob, mode: "next" | "last") => {
    const profile = byName.get(jobBot(job));
    if (!profile) return null;
    const visual = getBotVisual(profile);
    const failed =
      mode === "last" && (job.last_status === "error" || job.last_status === "failed" || Boolean(job.last_error));
    return (
      <button key={`${mode}-${job.id}`} type="button" className="task-row" onClick={() => onOpenBot(profile.name)}>
        <BotAvatar visual={visual} imageUrl={avatars[profile.name]} size="xs" />
        <span className="task-row-main">
          <span className="task-row-title">{job.name || "Routine"}</span>
          <span className="task-row-sub">{visual.label}</span>
        </span>
        <span className={`task-row-time${failed ? " err" : ""}`}>
          {mode === "next" ? formatUpcoming(job.next_run_at) : failed ? "Fehler" : formatRelativeTime(job.last_run_at)}
        </span>
        {mode === "last" &&
          (failed ? <AlertTriangle size={15} className="task-err" /> : <CheckCircle2 size={15} className="task-ok" />)}
      </button>
    );
  };

  return (
    <Sheet open={open} onClose={onClose}>
      <div className="sheet-header">
        <h2 className="sheet-title">Aufgaben</h2>
        <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
          <X size={20} />
        </button>
      </div>

      <div className="task-section-title">
        <Loader2 size={14} /> Jetzt aktiv
      </div>
      {working.length === 0 ? (
        <p className="settings-hint">Gerade arbeitet kein Bot.</p>
      ) : (
        <div className="task-list">
          {working.map((p) => {
            const visual = getBotVisual(p);
            return (
              <button key={p.name} type="button" className="task-row" onClick={() => onOpenBot(p.name)}>
                <BotAvatar visual={visual} imageUrl={avatars[p.name]} size="xs" working workKind={activity[p.name]?.kind} />
                <span className="task-row-main">
                  <span className="task-row-title">{visual.label}</span>
                  <span className="task-row-sub">
                    {workLabel(activity[p.name], (h) => resolveHandoffTarget(h, profiles).label) || "arbeitet gerade…"}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="task-section-title">
        <CalendarClock size={14} /> Als Nächstes
      </div>
      {error ? (
        <p className="settings-hint">Routinen konnten nicht geladen werden.</p>
      ) : jobs === null ? (
        <p className="settings-hint">Lädt…</p>
      ) : upcoming.length === 0 ? (
        <p className="settings-hint">Keine geplanten Routinen.</p>
      ) : (
        <div className="task-list">{upcoming.map((j) => row(j, "next"))}</div>
      )}

      <div className="task-section-title">
        <CheckCircle2 size={14} /> Zuletzt gelaufen
      </div>
      {recent.length === 0 ? (
        <p className="settings-hint">Noch nichts gelaufen.</p>
      ) : (
        <div className="task-list">{recent.map((j) => row(j, "last"))}</div>
      )}
    </Sheet>
  );
};
