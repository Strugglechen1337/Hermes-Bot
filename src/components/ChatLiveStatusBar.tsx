import React from "react";
import { RefreshCw, Square, Trash2, WifiOff } from "lucide-react";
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
  if (items.length === 0) return null;
  return (
    <div className="offline-queue-stack" role="status" aria-label="Warteschlange bei fehlender Verbindung">
      {items.map((item) => (
        <div key={item.id} className="offline-queue-card">
          <div className="offline-queue-head">
            <WifiOff size={13} />
            <span>{busy === item.id ? "Wird gesendet…" : item.session && item.session !== session
              ? "Im ursprünglichen Chat fortsetzen" : item.unconfirmed ? "Versand nicht bestätigt · erst Verlauf prüfen"
              : item.paused ? "Versand angehalten · bitte prüfen"
              : !connected ? "Wartet auf Verbindung oder freien Chat…" : "Versand vorgemerkt"}
              {volatile && " · nur bis zum Verlassen des Chats"}</span>
          </div>
          <div className="offline-queue-text">{item.text}</div>
          <div className="offline-queue-actions">
            <button
              type="button"
              className="btn sm"
              disabled={!connected || !!busy || !!(item.session && item.session !== session)}
              onClick={() => {
                if (!item.unconfirmed || window.confirm("Der Bot könnte die Nachricht bereits bearbeiten. Trotzdem erneut senden?")) onRetry(item);
              }}
            >
              <RefreshCw size={12} /> {item.unconfirmed ? "Erneut senden" : "Jetzt senden"}
            </button>
            <button
              type="button"
              className="btn sm ghost"
              disabled={busy === item.id}
              onClick={() => onRemove(item.id)}
            >
              <Trash2 size={12} /> Entfernen
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
