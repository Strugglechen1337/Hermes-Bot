import React from "react";
import { ArrowRightLeft } from "lucide-react";
import type { HermesProfile } from "../../shared/types";
import { normalizeHandle, resolveHandoffTarget, type BotHandoff } from "../lib/botHandoff";
import type { HandoffStatus, HandoffTargetState } from "../lib/handoffStatus";
import type { BotActivityMap } from "../lib/hermesApi";

const STATE_LABEL: Record<HandoffTargetState, string> = {
  open: "Status offen",
  answered: "Antwort erhalten",
  finished: "Ohne Antwort beendet",
  failed: "Nicht beantwortet",
};

interface HandoffCardProps {
  fromLabel: string;
  handoff: BotHandoff;
  status?: HandoffStatus;
  profiles: HermesProfile[];
  /** Part of the current round: open targets may show whether their bot is active. */
  live: boolean;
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
  activity,
  onOpenBot,
}) => {
  const targets = handoff.targets.map((t) => {
    const resolved = resolveHandoffTarget(t, profiles);
    const state: HandoffTargetState = status?.targets[normalizeHandle(t)] ?? "open";
    return { handle: t, ...resolved, state };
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
          const text = `${t.label}: ${STATE_LABEL[t.state]}${active ? ", gerade aktiv" : ""}`;
          return (
            <button
              key={t.handle}
              type="button"
              className={`handoff-chip state-${t.state}${active ? " working" : ""}`}
              disabled={!t.profile || !onOpenBot}
              onClick={() => t.profile && onOpenBot?.(t.profile)}
              aria-label={t.profile && onOpenBot ? `${text}. ${t.label} öffnen` : text}
              title={text}
            >
              {active && <span className="pulse-dot" aria-hidden="true" />}
              <span className="handoff-chip-name">{t.label}</span>
              <span className="handoff-chip-state">{STATE_LABEL[t.state]}</span>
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
