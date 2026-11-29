import React from "react";
import { CheckCircle2, CircleDashed, ClipboardList } from "lucide-react";
import type { DetectedSummaryCard } from "../lib/secretDetection";

/** Wrap-up after a bigger task: what is done, what is still open. */
export const SummaryCard: React.FC<{ summary: DetectedSummaryCard }> = ({ summary }) => (
  <div className="summary-card" role="group" aria-label="Zusammenfassung">
    <div className="summary-head">
      <ClipboardList size={15} />
      <span>Zusammenfassung</span>
    </div>
    {summary.done.length > 0 && (
      <ul className="summary-list">
        {summary.done.map((item, i) => (
          <li key={`d${i}`}>
            <CheckCircle2 size={15} className="summary-done" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    )}
    {summary.open.length > 0 && (
      <>
        <div className="summary-sub">Noch offen</div>
        <ul className="summary-list">
          {summary.open.map((item, i) => (
            <li key={`o${i}`}>
              <CircleDashed size={15} className="summary-open" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </>
    )}
  </div>
);
