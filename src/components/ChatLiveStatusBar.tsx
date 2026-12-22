import React from "react";
import { AlertCircle, Clock, Square } from "lucide-react";
import type { QueuedOfflineMessage } from "../lib/chatEnhancements";
import { toolActivityLabel } from "../lib/liveActivity";

export interface ChatLiveStatusBarProps {
  botLabel: string;
  isStreaming: boolean;
  activeTool: string | null;
  liveStatus: string | null;
  toolSteps: number;
  /** The web page the bot has open right now. */
  page: { host: string; title: string } | null;
  canInterrupt: boolean;
  onInterrupt: () => void;
}

/** The one place that says what the bot is doing: a single quiet line right above the text field. */
export const ChatLiveStatusBar: React.FC<ChatLiveStatusBarProps> = ({
  botLabel,
  isStreaming,
  activeTool,
  liveStatus,
  toolSteps,
  page,
  canInterrupt,
  onInterrupt,
}) => {
  if (!isStreaming && !activeTool && !liveStatus) return null;
  const action = activeTool ? toolActivityLabel(activeTool) : liveStatus || "schreibt…";
  return (
    <div className="composer-live-status" role="status" aria-live="polite">
      <span className="composer-live-dot" aria-hidden="true" />
      <span className="composer-live-text">
        <strong>{botLabel}</strong> {action}
        {toolSteps > 0 ? ` · Schritt ${toolSteps}` : ""}
        {page ? <span title={page.title}>{` · ${page.host}`}</span> : null}
      </span>
      {canInterrupt && (
        <button
          type="button"
          className="composer-live-stop"
          aria-label="Antwort stoppen"
          onClick={onInterrupt}
        >
          <Square size={10} fill="currentColor" /> Stopp
        </button>
      )}
    </div>
  );
};

export interface OfflineQueueStackProps {
  /** Already being sent: these can no longer be taken back. */
  onTheWay?: ReadonlySet<string>;
  items: QueuedOfflineMessage[];
  connected: boolean;
  busy: string;
  session: string | null;
  volatile: boolean;
  onRetry: (item: QueuedOfflineMessage) => void;
  onRemove: (id: string) => void;
}

export const OfflineQueueStack: React.FC<OfflineQueueStackProps> = ({
  items,
  connected,
  busy, session, volatile,
  onRetry,
  onRemove,
  onTheWay,
}) => {
  // While one is being sent, the chat already shows it as a normal bubble.
  const waiting = items.filter((item) => item.id !== busy);
  if (waiting.length === 0) return null;
  return (
    <div className="offline-queue-stack" role="status" aria-label="Noch nicht gesendete Nachrichten">
      {waiting.map((item) => {
        const elsewhere = Boolean(item.session && item.session !== session);
        const stopped = elsewhere || Boolean(item.paused);
        return (
          <div key={item.id} className={`msg-row user queued-msg${stopped ? " stopped" : ""}`}>
            <div className="msg-bubble">{item.text}</div>
            <div className="msg-time queued-msg-status">
              {stopped ? <AlertCircle size={12} aria-hidden="true" /> : <Clock size={12} aria-hidden="true" />}
              <span>
                {elsewhere
                  ? "Gehört zu einem anderen Chat"
                  : item.paused
                    ? "Nicht gesendet"
                    : connected
                      ? "Wird gesendet…"
                      : "Wird gesendet, sobald du online bist"}
                {volatile && " · nur solange der Chat offen ist"}
              </span>
              {stopped && !elsewhere && (
                <button type="button" className="queued-msg-btn" disabled={!connected || !!busy} onClick={() => onRetry(item)}>
                  Erneut senden
                </button>
              )}
              {!onTheWay?.has(item.id) && (
                <button type="button" className="queued-msg-btn" onClick={() => onRemove(item.id)}>
                  Löschen
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
