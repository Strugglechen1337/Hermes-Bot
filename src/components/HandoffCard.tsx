import React from "react";
import { ArrowRightLeft } from "lucide-react";
import type { HermesProfile } from "../../shared/types";
import { resolveHandoffTarget, type BotHandoff } from "../lib/botHandoff";
import type { BotActivityMap } from "../lib/hermesApi";

interface HandoffCardProps {
  fromLabel: string;
  handoff: BotHandoff;
  profiles: HermesProfile[];
  /** Latest hand-off of this chat: shows who is working right now. */
  live: boolean;
  activity: BotActivityMap;
  onOpenBot?: (profileName: string) => void;
}

export const HandoffCard: React.FC<HandoffCardProps> = ({
  fromLabel,
  handoff,
  profiles,
  live,
  activity,
  onOpenBot,
}) => {
  const targets = handoff.targets.map((t) => resolveHandoffTarget(t, profiles));
  const excerpt = handoff.message.length > 220 ? `${handoff.message.slice(0, 220)}…` : handoff.message;
  return (
    <div className="handoff-card" role="group" aria-label="Übergabe an anderen Bot">
      <div className="handoff-head">
        <ArrowRightLeft size={14} />
        <span>
          {fromLabel} → {targets.map((t) => t.label).join(", ")}
        </span>
      </div>
      {excerpt && <p className="handoff-text">{excerpt}</p>}
      {live && (
        <div className="handoff-status">
          {targets.map((t) => {
            const state = t.profile ? activity[t.profile] : undefined;
            const working = Boolean(state?.working);
            return (
              <button
                key={t.label}
                type="button"
                className={`handoff-chip${working ? " working" : ""}`}
                disabled={!t.profile || !onOpenBot}
                onClick={() => t.profile && onOpenBot?.(t.profile)}
              >
                {working && <span className="pulse-dot" />}
                {t.label} {working ? "arbeitet…" : state ? "bereit" : "…"}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
