import React, { useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { ApprovalDto } from "../lib/hermesApi";
import type { BotVisualIdentity as BotVisual } from "../lib/botTheme";
import { formatRelativeTime } from "../lib/format";
import { BotAvatar } from "./BotAvatar";

/** A bot asks for the user's OK (from bin/ask-approval): shown on top of the app until it is decided. */
export const ApprovalCard: React.FC<{
  approval: ApprovalDto;
  visual: BotVisual;
  avatarUrl?: string | null;
  more: number;
  busy: boolean;
  error: string | null;
  onDecide: (decision: "approve" | "decline") => void;
}> = ({ approval, visual, avatarUrl, more, busy, error, onDecide }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="approval-card" role="alertdialog" aria-label={`${visual.label} bittet um Freigabe`}>
      <button type="button" className="approval-card-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <BotAvatar visual={visual} imageUrl={avatarUrl} size="sm" />
        <div className="approval-card-text">
          <div className="approval-card-kicker">
            <ShieldCheck size={13} /> {visual.label} bittet um Freigabe · {formatRelativeTime(approval.createdAt)}
            {more > 0 && <span className="approval-card-more">+{more}</span>}
          </div>
          <div className="approval-card-title">{approval.title}</div>
          {approval.detail && <div className={`approval-card-detail${open ? " open" : ""}`}>{approval.detail}</div>}
        </div>
      </button>
      {error && <div className="approval-card-error">{error}</div>}
      <div className="approval-card-actions">
        <button type="button" className="btn sm" disabled={busy} onClick={() => onDecide("decline")}>
          Ablehnen
        </button>
        <button type="button" className="btn sm primary" disabled={busy} onClick={() => onDecide("approve")}>
          {busy ? "Sende…" : "Freigeben"}
        </button>
      </div>
    </div>
  );
};
