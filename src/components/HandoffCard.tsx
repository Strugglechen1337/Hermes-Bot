import React from "react";
import { ArrowRightLeft } from "lucide-react";
import type { HermesProfile } from "../../shared/types";
import { normalizeHandle, resolveHandoffTarget, type BotHandoff } from "../lib/botHandoff";
import type { HandoffOpenReason, HandoffStatus, HandoffTargetState } from "../lib/handoffStatus";
import type { BotActivityMap } from "../lib/hermesApi";

const STATE_LABEL: Record<HandoffTargetState, string> = {
  open: "Status offen",
  answered: "Antwort erhalten",
  finished: "Ohne Antwort beendet",
  failed: "Nicht beantwortet",
};

/** Hermes' own reason a request is still open. "waiting" ones need the user in that bot's chat. */
const REASON_LABEL: Record<HandoffOpenReason, string> = {
  waiting_approval: "wartet auf Freigabe",
  waiting_clarify: "wartet auf Rückfrage",
  unreachable: "nicht erreichbar",
  paused: "startet neu",
  working: "arbeitet daran",
  unclear: "Zustellung unklar",
  queued: "in Warteschlange",
};

/** Open requests from an earlier round that is older than this read as "Keine Rückmeldung". */
export const HANDOFF_STALE_MS = 15 * 60 * 1000;

interface HandoffCardProps {
  fromLabel: string;
  handoff: BotHandoff;
  status?: HandoffStatus;
  profiles: HermesProfile[];
  /** Part of the current round: open targets may show whether their bot is active. */
  live: boolean;
  /** Earlier round and long ago: an open target without a reason reads "Keine Rückmeldung". */
  stale?: boolean;
  activity: BotActivityMap;
  onOpenBot?: (profileName: string) => void;
}

/** One compact card per `message_agent` call: who asked whom, and what is known per target. */
export const HandoffCard: React.FC<HandoffCardProps> = ({
  fromLabel,
  handoff,
  status,
  profiles,
  live,
  stale = false,
  activity,
  onOpenBot,
}) => {
  const targets = handoff.targets.map((t) => {
    const resolved = resolveHandoffTarget(t, profiles);
    const key = normalizeHandle(t);
    const state: HandoffTargetState = status?.targets[key] ?? "open";
    const reason = state === "open" ? status?.reasons?.[key] : undefined;
    // Hermes said the wait is over; without any outcome, fall back to an old earlier round.
    const quiet = state === "open" && (Boolean(status?.expired?.[key]) || (!reason && stale && !live));
    const head = quiet ? "Keine Rückmeldung" : STATE_LABEL[state];
    const stateText = reason ? `${head} · ${REASON_LABEL[reason]}` : head;
    // On the chip the reason alone says it best (and fits a phone); the label keeps the full text.
    const shortText = reason ? REASON_LABEL[reason].replace(/^./, (c) => c.toUpperCase()) : head;
    return { handle: t, ...resolved, state, stateText, shortText, quiet, reason };
  });
  const answered = targets.filter((t) => t.state === "answered").length;
  const excerpt = handoff.message.length > 400 ? `${handoff.message.slice(0, 400)}…` : handoff.message;
  return (
    <div className="handoff-card" role="group" aria-label={`Anfrage von ${fromLabel} an ${targets.map((t) => t.label).join(", ")}`}>
      <div className="handoff-head">
        <ArrowRightLeft size={14} aria-hidden="true" />
        <span className="handoff-route">
          {fromLabel} → {targets.map((t) => t.label).join(", ")}
        </span>
        {targets.length > 1 && (
          <span className="handoff-count">
            {answered}/{targets.length} Antworten
          </span>
        )}
      </div>
      <div className="handoff-status">
        {targets.map((t) => {
          const active = live && t.state === "open" && t.profile ? Boolean(activity[t.profile]?.working) : false;
          const text = `${t.label}: ${t.stateText}${active ? ", gerade aktiv" : ""}`;
          const waiting = t.reason === "waiting_approval" || t.reason === "waiting_clarify";
          return (
            <button
              key={t.handle}
              type="button"
              className={`handoff-chip state-${t.quiet ? "quiet" : t.state}${waiting ? " needs-user" : ""}${active ? " working" : ""}`}
              disabled={!t.profile || !onOpenBot}
              onClick={() => t.profile && onOpenBot?.(t.profile)}
              aria-label={t.profile && onOpenBot ? `${text}. ${t.label} öffnen` : text}
              title={text}
            >
              {active && <span className="pulse-dot" aria-hidden="true" />}
              <span className="handoff-chip-name">{t.label}</span>
              <span className="handoff-chip-state">{t.shortText}</span>
            </button>
          );
        })}
      </div>
      {excerpt && (
        <details className="handoff-details">
          <summary>Anfrage anzeigen</summary>
          <p className="handoff-text">{excerpt}</p>
        </details>
      )}
    </div>
  );
};
