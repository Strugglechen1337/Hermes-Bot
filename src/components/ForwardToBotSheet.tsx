import { Forward, X } from "lucide-react";
import { Sheet } from "./Sheet";

/** Picks the bot a message is forwarded to; the text lands in that bot's composer. Split out of DirectChatView in v4.58.6. */
export function ForwardToBotSheet({
  text,
  teammates,
  onPick,
  onClose,
}: {
  /** The message to forward; null keeps the sheet closed. */
  text: string | null;
  teammates: Array<{ name: string; label: string }>;
  onPick: (botName: string, text: string) => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={Boolean(text)} onClose={onClose}>
      <div className="sheet-header">
        <h2 className="sheet-title">An Bot weiterleiten</h2>
        <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      <p style={{ margin: "0 0 12px", fontSize: "0.82rem", color: "var(--text-secondary)" }}>
        Wähle einen Bot – die Nachricht wird in dessen Eingabefeld übernommen, damit du vor dem
        Senden noch etwas ergänzen kannst.
      </p>
      <div className="card-stack">
        {teammates.map((tm) => (
          <button
            key={tm.name}
            type="button"
            className="btn full"
            style={{ justifyContent: "space-between" }}
            onClick={() => {
              if (text) onPick(tm.name, text);
              onClose();
            }}
          >
            <span>{tm.label}</span>
            <Forward size={15} style={{ color: "var(--accent-send)" }} />
          </button>
        ))}
      </div>
    </Sheet>
  );
}
