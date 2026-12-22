import React from "react";
import { AlertCircle, Clock, Square } from "lucide-react";
import type { QueuedOfflineMessage } from "../lib/chatEnhancements";

function formatActiveToolStatus(activeTool: string | null, liveStatus: string | null): string {
  if (activeTool) {
    const t = activeTool.toLowerCase();
    if (t.includes("web") || t.includes("search") || t.includes("fetch")) return "sucht im Web…";
    if (t.includes("browser")) return "nutzt den Browser…";
    if (t.includes("read") || t.includes("view") || t.includes("file")) return "liest Dateien…";
    if (t.includes("write") || t.includes("patch") || t.includes("edit")) return "bearbeitet Datei…";
    if (t.includes("terminal") || t.includes("exec") || t.includes("bash")) return "führt Befehl aus…";
    if (t.includes("message_agent")) return "fragt einen Team-Bot…";
    return `nutzt ${activeTool}…`;
  }
  return liveStatus || "schreibt…";
}

export interface ChatLiveStatusBarProps {
  botLabel: string;
  isStreaming: boolean;
  activeTool: string | null;
  liveStatus: string | null;
  toolSteps: number;
  canInterrupt: boolean;
  onInterrupt: () => void;
}

/** Compact single-line live activity strip right above the composer so users see tool progress at a glance. */
export const ChatLiveStatusBar: React.FC<ChatLiveStatusBarProps> = ({
  botLabel,
  isStreaming,
  activeTool,
  liveStatus,
  toolSteps,
  canInterrupt,
  onInterrupt,
}) => {
  if (!isStreaming) return null;
  const action = formatActiveToolStatus(activeTool, liveStatus);
  return (
    <div className="composer-live-status" role="status" aria-live="polite">
      <span className="composer-live-dot" aria-hidden="true" />
      <span className="composer-live-text">
        <strong>{botLabel}</strong> {action}
        {toolSteps > 0 ? ` · Schritt ${toolSteps}` : ""}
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
              <button type="button" className="queued-msg-btn" onClick={() => onRemove(item.id)}>
                Löschen
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
