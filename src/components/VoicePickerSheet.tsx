import React, { useEffect, useRef, useState } from "react";
import { Check, KeyRound, Square, Volume2, X } from "lucide-react";
import { Sheet } from "./Sheet";
import {
  setBotVoice,
  setOpenAiVoiceKey,
  stopSpeaking,
  subscribeServerVoices,
  subscribeTtsState,
  toggleSpeakText,
  type ServerVoices,
} from "../lib/tts";

type Voice = ServerVoices["voices"][number];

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
  const [keyInput, setKeyInput] = useState("");
  const [showKeyForm, setShowKeyForm] = useState(false);
  const wasOpenRef = useRef(open);

  useEffect(() => subscribeServerVoices(setVoices), []);
  useEffect(() => subscribeTtsState(setSpeaking), []);
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (wasOpen && !open) {
      stopSpeaking();
      setKeyInput("");
      setShowKeyForm(false);
    }
  }, [open]);

  const current = voices?.assignments[profile] ?? null;
  const users = (id: string) =>
    Object.entries(voices?.assignments ?? {})
      .filter(([bot, v]) => v === id && bot !== profile)
      .map(([bot]) => bot);
  const chatGptVoices = (voices?.voices ?? []).filter((v) => v.engine === "openai");
  const localVoices = (voices?.voices ?? []).filter((v) => v.engine !== "openai");
  const fallbackLabel = localVoices.find((v) => v.id === voices?.fallback[profile])?.label;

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

  async function saveKey(key: string | null) {
    setBusy(true);
    setError(null);
    try {
      await setOpenAiVoiceKey(key);
      setKeyInput("");
      setShowKeyForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Schlüssel konnte nicht gespeichert werden.");
    } finally {
      setBusy(false);
    }
  }

  const renderVoice = (v: Voice) => {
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
          <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>{v.label.replace(" (ChatGPT)", "")}</div>
          {others.length > 0 && <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>auch bei {others.join(", ")}</div>}
        </button>
        {current === v.id && <Check size={18} style={{ color: "var(--accent)" }} />}
      </div>
    );
  };

  return (
    <Sheet open={open} onClose={onClose}>
      <div className="sheet-header">
        <h2 className="sheet-title">Stimme von {label}</h2>
        <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      <p className="settings-hint">
        Mit dieser Stimme liest {label} Antworten vor und beantwortet Sprachnachrichten. Tippe auf den Lautsprecher für eine
        Hörprobe.
      </p>
      {error && (
        <div className="notice err" style={{ marginTop: 12 }}>
          <span>{error}</span>
        </div>
      )}
      {!voices && <p className="settings-hint" style={{ marginTop: 14 }}>Lade…</p>}

      {voices && (
        <>
          <div className="task-section-title" style={{ marginTop: 16 }}>ChatGPT-Stimmen</div>
          {!voices.openaiConfigured || showKeyForm ? (
            <div className="card" style={{ padding: "12px", display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={{ fontSize: "0.85rem", color: "var(--text-secondary)" }}>
                Mit einem OpenAI-API-Schlüssel (platform.openai.com) klingen deine Bots wie ChatGPT. Das kostet bei OpenAI
                ein paar Cent pro vorgelesener Minute. Der Schlüssel bleibt auf deinem Server und wird nie wieder angezeigt;
                die Bots selbst nutzen ihn nicht.
              </span>
              <input
                type="password"
                className="input"
                autoComplete="off"
                placeholder="sk-…"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
              />
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn primary" disabled={busy || !keyInput.trim()} onClick={() => void saveKey(keyInput.trim())}>
                  {busy ? "Prüfe…" : "Schlüssel prüfen und speichern"}
                </button>
                {showKeyForm && (
                  <button type="button" className="btn" disabled={busy} onClick={() => setShowKeyForm(false)}>
                    Abbrechen
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{chatGptVoices.map(renderVoice)}</div>
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <button type="button" className="btn" disabled={busy} onClick={() => setShowKeyForm(true)}>
                  <KeyRound size={14} /> Schlüssel ändern
                </button>
                <button type="button" className="btn" disabled={busy} onClick={() => void saveKey(null)}>
                  Schlüssel entfernen
                </button>
              </div>
              <p className="settings-footnote" style={{ textAlign: "left" }}>
                Jeder Bot hat automatisch seine eigene ChatGPT-Stimme. Ist das OpenAI-Guthaben leer oder OpenAI nicht
                erreichbar, liest {label} mit der lokalen Ersatzstimme
                {fallbackLabel ? ` „${fallbackLabel}“` : ""}. Wählst du unten eine lokale Stimme, bleibt {label} bei ihr.
              </p>
            </>
          )}

          <div className="task-section-title" style={{ marginTop: 16 }}>Lokale Stimmen (kostenlos, Text bleibt auf dem Server)</div>
          {localVoices.length === 0 ? (
            <div className="notice" style={{ marginTop: 4 }}>
              <span>Auf dem Server sind keine lokalen Stimmen installiert. Ohne ChatGPT-Stimme liest dein Gerät vor.</span>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{localVoices.map(renderVoice)}</div>
          )}
        </>
      )}
    </Sheet>
  );
};
