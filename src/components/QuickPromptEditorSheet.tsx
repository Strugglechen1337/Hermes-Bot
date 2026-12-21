import React, { useState } from "react";
import { Trash2, X } from "lucide-react";
import type { QuickPromptItem } from "../lib/hermesApi";
import { Sheet } from "./Sheet";

/** Edits a bot's quick actions (the chips above the composer). Split out of DirectChatView in v4.58.6. */
export function QuickPromptEditorSheet({
  open,
  botLabel,
  prompts,
  onAdd,
  onRemove,
  onClose,
}: {
  open: boolean;
  botLabel: string;
  prompts: QuickPromptItem[];
  /** Saves the new action; the sheet closes afterwards. */
  onAdd: (item: QuickPromptItem) => void;
  onRemove: (index: number) => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState("");
  const [prompt, setPrompt] = useState("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextLabel = label.trim();
    const nextPrompt = prompt.trim();
    if (!nextLabel || !nextPrompt) return;
    onAdd({ label: nextLabel, prompt: nextPrompt });
    setLabel("");
    setPrompt("");
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose}>
      <div className="sheet-header">
        <h2 className="sheet-title">Schnell-Aktionen · {botLabel}</h2>
        <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
          <X size={20} />
        </button>
      </div>

      {prompts.length > 0 && (
        <div className="card-stack" style={{ marginBottom: 14 }}>
          {prompts.map((qp, idx) => (
            <div
              key={`${qp.label}-${idx}`}
              className="card"
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px" }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: "0.86rem" }}>{qp.label}</div>
                <div
                  style={{
                    fontSize: "0.76rem",
                    color: "var(--text-muted)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {qp.prompt}
                </div>
              </div>
              <button
                type="button"
                className="icon-btn ghost"
                aria-label={`${qp.label} entfernen`}
                onClick={() => onRemove(idx)}
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="qp-label">Button-Titel (kurz)</label>
          <input
            id="qp-label"
            className="input"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="z. B. Tages-Update, Einkaufsliste, Server-Check"
          />
        </div>
        <div className="field">
          <label htmlFor="qp-prompt">Nachricht an {botLabel}</label>
          <textarea
            id="qp-prompt"
            className="textarea"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Welche Aufgabe soll beim Antippen eingefügt werden?"
          />
        </div>
        <button type="submit" className="btn primary full" disabled={!label.trim() || !prompt.trim()}>
          Schnell-Aktion speichern
        </button>
      </form>
    </Sheet>
  );
}
