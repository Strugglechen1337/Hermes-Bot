import React, { useEffect, useState } from "react";
import { Check, Square, Volume2, X } from "lucide-react";
import { Sheet } from "./Sheet";
import { setBotVoice, stopSpeaking, subscribeServerVoices, subscribeTtsState, toggleSpeakText, type ServerVoices } from "../lib/tts";

/** Picks the voice a bot reads its replies with; tapping the speaker plays a short sample. */
export const VoicePickerSheet: React.FC<{ open: boolean; profile: string; label: string; onClose: () => void }> = ({
  open,
  profile,
  label,
  onClose,
}) => {
  const [voices, setVoices] = useState<ServerVoices | null>(null);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => subscribeServerVoices(setVoices), []);
  useEffect(() => subscribeTtsState(setSpeaking), []);
  useEffect(() => {
    if (!open) stopSpeaking();
  }, [open]);

  const current = voices?.assignments[profile] ?? null;
  const users = (id: string) =>
    Object.entries(voices?.assignments ?? {})
      .filter(([bot, v]) => v === id && bot !== profile)
      .map(([bot]) => bot);

  async function choose(id: string) {
    if (id === current) return;
    setBusy(true);
    setError(null);
    try {
      await setBotVoice(profile, id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Stimme konnte nicht gespeichert werden.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose}>
      <div className="sheet-header">
        <h2 className="sheet-title">Stimme von {label}</h2>
        <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      <p className="settings-hint">
        Mit dieser Stimme liest {label} Antworten vor (Knopf „Vorlesen" unter jeder Nachricht). Die Stimmen laufen auf deinem
        Server, der Text verlässt ihn nicht. Tippe auf den Lautsprecher für eine Hörprobe.
      </p>
      {error && (
        <div className="notice err" style={{ marginTop: 12 }}>
          <span>{error}</span>
        </div>
      )}
      {!voices && <p className="settings-hint" style={{ marginTop: 14 }}>Lade…</p>}
      {voices && !voices.available && (
        <div className="notice" style={{ marginTop: 12 }}>
          <span>Auf dem Server sind keine Stimmen installiert. Vorgelesen wird mit der Stimme deines Geräts.</span>
        </div>
      )}
      {voices?.available && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 14 }}>
          {voices.voices.map((v) => {
            const key = `voice-preview-${v.id}`;
            const others = users(v.id);
            return (
              <div
                key={v.id}
                className="card"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "10px 12px",
                  outline: current === v.id ? "2px solid var(--accent)" : undefined,
                }}
              >
                <button
                  type="button"
                  className="icon-btn ghost"
                  aria-label={speaking === key ? "Hörprobe stoppen" : `Hörprobe ${v.label}`}
                  onClick={() => toggleSpeakText(key, `Hallo, ich bin ${label}. So klinge ich, wenn ich dir etwas vorlese.`, { voice: v.id })}
                >
                  {speaking === key ? <Square size={16} /> : <Volume2 size={18} />}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void choose(v.id)}
                  style={{ flex: 1, minWidth: 0, textAlign: "left", background: "none", border: 0, color: "inherit", padding: 0 }}
                >
                  <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>{v.label}</div>
                  {others.length > 0 && (
                    <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>auch bei {others.join(", ")}</div>
                  )}
                </button>
                {current === v.id && <Check size={18} style={{ color: "var(--accent)" }} />}
              </div>
            );
          })}
        </div>
      )}
    </Sheet>
  );
};
