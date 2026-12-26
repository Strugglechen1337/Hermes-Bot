import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  ChevronRight,
  CheckCircle2,
  X,
} from "lucide-react";
import type { HermesCronJob, HermesProfile } from "../../shared/types";
import { getBotVisual } from "../lib/botTheme";
import {
  formatRelativeTime,
  formatUpcoming,
  toTimestampMs,
} from "../lib/format";
import { fetchCronJobs, fetchToday, type TodayRunDto } from "../lib/hermesApi";
import { countToday, notableRuns, todayLine } from "../lib/todaySummary";
import { runsConstantly } from "../lib/scheduleText";
import { useBotActivity } from "../lib/useBotActivity";
import { workLabel } from "../lib/liveActivity";
import { resolveHandoffTarget } from "../lib/botHandoff";
import { BotAvatar } from "./BotAvatar";
import { Sheet } from "./Sheet";

interface TasksSheetProps {
  inline?: boolean;
  open: boolean;
  onClose: () => void;
  profiles: HermesProfile[];
  avatars: Record<string, string | null | undefined>;
  onOpenBot: (profileName: string) => void;
}

function jobBot(job: HermesCronJob): string {
  return (job.profile_name || job.profile || "default").toString();
}

/** Everything the bots do in one place: working right now, next routines, last runs. */
export const TasksSheet: React.FC<TasksSheetProps> = ({
  inline,
  open,
  onClose,
  profiles,
  avatars,
  onOpenBot,
}) => {
  const [retry, setRetry] = useState(0);
  const [report, setReport] = useState(false);
  const close = () => {
    setReport(false);
    onClose();
  };
  const [jobs, setJobs] = useState<HermesCronJob[] | null>(null);
  const [todayError, setTodayError] = useState(false);
  const [error, setError] = useState(false);
  const names = useMemo(() => profiles.map((p) => p.name), [profiles]);
  // v4.58.5: the inline list on Today is only glanced at; the open sheet keeps the quick 4 s pace.
  const activity = useBotActivity(names, inline ? 10_000 : 4000, open);
  // what the bots did today: every routine run (reported, silent, skipped, failed) and your chat messages
  const [today, setToday] = useState<{
    runs: TodayRunDto[];
    chatMessages: Record<string, number>;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const refresh = () => {
      // hidden app: wait; the visibilitychange listener refreshes on return
      if (document.visibilityState === "hidden") return;
      if (document.hidden) return;
      setError(false);
      void fetchCronJobs("all")
        .then((list) => {
          if (!cancelled) setJobs(list);
        })
        .catch(() => {
          if (!cancelled) setError(true);
        });
      void fetchToday()
        .then((t) => {
          if (!cancelled) {
            setToday(t);
            setTodayError(false);
          }
        })
        .catch(() => {
          if (!cancelled) setTodayError(true);
        });
    };
    refresh();
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      cancelled = true;
    };
  }, [open, retry]);

  const byName = useMemo(
    () => new Map(profiles.map((p) => [p.name, p])),
    [profiles],
  );
  // Only jobs of bots that are visible here (private/hidden bots are not in `profiles`).
  const visibleJobs = useMemo(
    () => (jobs || []).filter((j) => byName.has(jobBot(j))),
    [jobs, byName],
  );
  const working = profiles.filter((p) => activity[p.name]?.working);
  const upcoming = useMemo(() => {
    const planned = visibleJobs
      .filter((j) => j.enabled && toTimestampMs(j.next_run_at) !== null)
      .sort((a, b) => (toTimestampMs(a.next_run_at) ?? 0) - (toTimestampMs(b.next_run_at) ?? 0));
    // A check every few minutes would always be "next" and hide what is really coming up.
    const notable = planned.filter((j) => !runsConstantly(j.schedule_display || j.schedule?.display || j.schedule?.expr));
    return (notable.length ? notable : planned).slice(0, 6);
  }, [visibleJobs]);
  // today's runs of the bots shown here (private and hidden ones stay out)
  const todayRuns = useMemo(
    () => (today?.runs || []).filter((r) => byName.has(r.bot)),
    [today, byName],
  );
  const todayChats = useMemo(
    () =>
      Object.entries(today?.chatMessages || {})
        .filter(([bot]) => byName.has(bot))
        .sort((a, b) => b[1] - a[1]),
    [today, byName],
  );

  const row = (job: HermesCronJob, mode: "next" | "last") => {
    const profile = byName.get(jobBot(job));
    if (!profile) return null;
    const visual = getBotVisual(profile);
    const failed =
      mode === "last" &&
      (job.last_status === "error" ||
        job.last_status === "failed" ||
        Boolean(job.last_error));
    return (
      <button
        key={`${mode}-${job.id}`}
        type="button"
        className="task-row"
        onClick={() => onOpenBot(profile.name)}
      >
        <BotAvatar visual={visual} imageUrl={avatars[profile.name]} size="xs" />
        <span className="task-row-main">
          <span className="task-row-title">{job.name || "Routine"}</span>
          <span className="task-row-sub">{visual.label}</span>
        </span>
        <span className={`task-row-time${failed ? " err" : ""}`}>
          {mode === "next"
            ? formatUpcoming(job.next_run_at)
            : failed
              ? "Fehler"
              : formatRelativeTime(job.last_run_at)}
        </span>
        {mode === "last" &&
          (failed ? (
            <AlertTriangle size={15} className="task-err" />
          ) : (
            <CheckCircle2 size={15} className="task-ok" />
          ))}
      </button>
    );
  };

  const counts = countToday(todayRuns);
  const highlights = notableRuns(todayRuns, todayRuns.length).sort(
    (a, b) => Number(b.outcome === "failed") - Number(a.outcome === "failed"),
  );
  const limit = counts.failed;
  const renderRun = (r: TodayRunDto) => {
    const profile = byName.get(r.bot)!;
    const visual = getBotVisual(profile);
    const failed = r.outcome === "failed";
    return (
      <button
        key={`${r.bot}-${r.at}-${r.routine}`}
        type="button"
        className="task-row"
        onClick={() => onOpenBot(r.bot)}
      >
        <BotAvatar visual={visual} imageUrl={avatars[r.bot]} size="xs" />
        <span className="task-row-main">
          <span className="task-row-title">{r.routine}</span>
          <span className="task-row-sub">
            {failed ? "Lauf fehlgeschlagen" : r.preview || visual.label}
          </span>
        </span>
        <span className={`task-row-time${failed ? " err" : ""}`}>
          {formatRelativeTime(r.at * 1000)}
        </span>
        {failed ? (
          <AlertTriangle size={15} className="task-err" />
        ) : (
          <CheckCircle2 size={15} className="task-ok" />
        )}
      </button>
    );
  };
  const content = (
    <>
      <div className="sheet-header">
        <h2 className="sheet-title">Tagesbericht</h2>
        <button
          type="button"
          className="icon-btn ghost"
          aria-label="Schließen"
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>

      {todayError ? (
        <div role="alert">Tagesbericht zurzeit nicht verfügbar. <button className="btn sm" onClick={() => {setTodayError(false); setToday(null); setRetry(n => n + 1);}}>Erneut laden</button></div>
      ) : today === null ? (
        <p role="status">Lädt …</p>
      ) : (
        <>
          <p className="today-line">{todayLine(counts)}</p>
          <div className="task-list">
            {highlights.slice(0, limit).map(renderRun)}
          </div>
          {highlights.length > limit && (
            <details>
              <summary>Meldungen · {highlights.length - limit}</summary>
              <div className="task-list">
                {highlights.slice(limit).map(renderRun)}
              </div>
            </details>
          )}
        </>
      )}
      {working.length > 0 && (
        <details>
          <summary>Jetzt aktiv · {working.length}</summary>
          <div className="task-list">
            {working.map((p) => {
              const visual = getBotVisual(p);
              return (
                <button
                  key={p.name}
                  type="button"
                  className="task-row"
                  onClick={() => onOpenBot(p.name)}
                >
                  <BotAvatar
                    visual={visual}
                    imageUrl={avatars[p.name]}
                    size="xs"
                    working
                    workKind={activity[p.name]?.kind}
                  />
                  <span className="task-row-main">
                    <span className="task-row-title">{visual.label}</span>
                    <span className="task-row-sub">
                      {workLabel(
                        activity[p.name],
                        (h) => resolveHandoffTarget(h, profiles).label,
                      ) || "arbeitet gerade…"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </details>
      )}
      <details>
        <summary>
          Als Nächstes{upcoming.length ? " · " + upcoming.length : ""}
        </summary>
        {error ? (
          <p className="settings-hint">
            Routinen konnten nicht geladen werden.
          </p>
        ) : jobs === null ? (
          <p className="settings-hint">Lädt…</p>
        ) : upcoming.length === 0 ? (
          <p className="settings-hint">Keine geplanten Routinen.</p>
        ) : (
          <div className="task-list">{upcoming.map((j) => row(j, "next"))}</div>
        )}
      </details>
      {todayChats.length > 0 && (
        <details>
          <summary>Chats heute · {todayChats.length}</summary>
          {todayChats.map(([bot, n]) => (
            <button
              type="button"
              className="task-row"
              key={bot}
              onClick={() => onOpenBot(bot)}
            >
              <span className="task-row-main">
                {getBotVisual(byName.get(bot)!).label}
              </span>
              <span className="task-row-time">
                {n === 1 ? "1 Nachricht" : n + " Nachrichten"}
              </span>
            </button>
          ))}
        </details>
      )}
    </>
  );
  const daily = todayError
    ? "Derzeit nicht verfügbar"
    : !today
      ? "Wird geladen …"
      : !counts.total
        ? "Noch keine Routine gelaufen"
        : (counts.total === 1 ? "1 Lauf" : counts.total + " Läufe") +
          (counts.failed ? " · " + counts.failed + " Fehler" : "") +
          (counts.skipped ? " · " + counts.skipped + " übersprungen" : "");
  return (
    <>
      {inline && (
        <>
          {working.length > 0 && (
            <div className="day-section">
              <h3>
                <i />
                Jetzt aktiv {working.length > 2 && "· " + working.length}
              </h3>
              {working.slice(0, 2).map((p) => {
                const visual = getBotVisual(p);
                return (
                  <button
                    key={p.name}
                    type="button"
                    className="day-row"
                    onClick={() => onOpenBot(p.name)}
                  >
                    <BotAvatar
                      visual={visual}
                      imageUrl={avatars[p.name]}
                      size="sm"
                      working
                      workKind={activity[p.name]?.kind}
                    />
                    <span>
                      {visual.label}
                      <small>
                        {workLabel(
                          activity[p.name],
                          (h) => resolveHandoffTarget(h, profiles).label,
                        ) || "arbeitet gerade…"}
                      </small>
                    </span>
                    <ChevronRight size={17} />
                  </button>
                );
              })}
            </div>
          )}
          {upcoming[0] && (
            <div className="day-section">
              <h3>Als Nächstes</h3>
              {row(upcoming[0], "next")}
            </div>
          )}
          <button
            className="day-row day-report"
            onClick={() => setReport(true)}
          >
            <CalendarClock size={19} />
            <span>
              {counts.failed ? "Tagesbericht · Bitte prüfen" : "Tagesbericht"}
              <small className={counts.failed ? "day-failure" : ""}>
                {daily}
              </small>
            </span>
            <ChevronRight size={17} />
          </button>
        </>
      )}
      {(!inline || report) && (
        <Sheet open={open} onClose={close}>
          <div className="day-full">{content}</div>
        </Sheet>
      )}
    </>
  );
};
