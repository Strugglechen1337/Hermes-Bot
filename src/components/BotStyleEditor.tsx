import React, { useEffect, useState } from "react";
import { Check, Feather } from "lucide-react";
import {
  fetchBotStyle,
  saveBotStyle,
  saveStyleForAllBots,
  type BotStyleValue,
} from "../lib/hermesApi";
import { SettingsSection } from "./SettingsSection";
import { UiGroup } from "./UiList";

const TONES: [BotStyleValue["tone"], string][] = [
  ["standard", "Wie bisher"],
  ["professionell", "Professionell"],
  ["herzlich", "Herzlich"],
  ["verspielt", "Verspielt"],
  ["knapp", "Kurz & knapp"],
  ["eigen", "Eigener Stil"],
];
const LENGTHS: [BotStyleValue["length"], string][] = [
  ["kurz", "Kurz"],
  ["normal", "Normal"],
  ["ausfuehrlich", "Ausführlich"],
];
const EMOJIS: [BotStyleValue["emoji"], string][] = [
  ["auto", "Wie bisher"],
  ["keine", "Keine"],
  ["wenige", "Wenige"],
  ["viele", "Viele"],
];
const DEFAULT: BotStyleValue = { tone: "standard", length: "normal", emoji: "auto", custom: "" };

const toneLabel = (v: BotStyleValue) =>
  v.tone === "eigen" ? v.custom || "Eigener Stil" : TONES.find(([k]) => k === v.tone)?.[1] || "Wie bisher";

/** Writing style of one bot: tone, length, emojis. Adds to the bot's personality, never replaces it. */
export const BotStyleEditor: React.FC<{
  profile: string;
  disabled?: boolean;
  /** Called after the SOUL.md changed on the server, so an open editor can reload it. */
  onSoulChanged?: () => void;
}> = ({ profile, disabled, onSoulChanged }) => {
  const [style, setStyle] = useState<BotStyleValue>(DEFAULT);
  const [loaded, setLoaded] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setUnavailable(false);
    setMessage(null);
    void fetchBotStyle(profile)
      .then((s) => {
        if (!cancelled) {
          setStyle(s);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) setUnavailable(true);
      });
    return () => {
      cancelled = true;
    };
  }, [profile]);

  async function run(all: boolean) {
    setBusy(true);
    setMessage(null);
    try {
      if (all) {
        const res = await saveStyleForAllBots(style);
        setMessage(`Für ${res.changed.length} Bots übernommen${res.skipped.length ? `, ${res.skipped.length} ohne Persönlichkeitsdatei übersprungen` : ""}.`);
      } else {
        await saveBotStyle(profile, style);
        setMessage("Gespeichert. Neue Chats nutzen den Stil.");
      }
      onSoulChanged?.();
    } catch {
      setMessage("Konnte nicht gespeichert werden.");
    } finally {
      setBusy(false);
    }
  }

  if (unavailable) return null;
  const seg = <T extends string>(items: [T, string][], value: T, set: (v: T) => void) => (
    <div className="sound-seg style-seg" role="group">
      {items.map(([k, label]) => (
        <button key={k} type="button" className={value === k ? "on" : ""} disabled={disabled || busy} onClick={() => set(k)}>
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <UiGroup title="Schreibstil">
      <SettingsSection icon={<Feather size={18} />} title="Wie dieser Bot schreibt" status={loaded ? toneLabel(style) : undefined}>
        <p className="settings-hint">Ergänzt die Persönlichkeit des Bots, ändert nur Ton und Ausdruck. Wirkt in neuen Chats.</p>
        <div className="style-label">Ton</div>
        {seg(TONES, style.tone, (tone) => setStyle((s) => ({ ...s, tone })))}
        {style.tone === "eigen" && (
          <input
            className="input"
            style={{ marginTop: 8 }}
            maxLength={200}
            aria-label="Eigener Stil"
            placeholder="z. B. wie ein trockener Butler"
            value={style.custom}
            disabled={disabled || busy}
            onChange={(e) => setStyle((s) => ({ ...s, custom: e.target.value }))}
          />
        )}
        <div className="style-label">Länge</div>
        {seg(LENGTHS, style.length, (length) => setStyle((s) => ({ ...s, length })))}
        <div className="style-label">Emojis</div>
        {seg(EMOJIS, style.emoji, (emoji) => setStyle((s) => ({ ...s, emoji })))}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
          <button type="button" className="btn sm primary" disabled={disabled || busy || !loaded} onClick={() => void run(false)}>
            <Check size={14} /> {busy ? "Speichere…" : "Speichern"}
          </button>
          <button type="button" className="btn sm" disabled={disabled || busy || !loaded} onClick={() => void run(true)}>
            Für alle Bots übernehmen
          </button>
        </div>
        {message && <div className="settings-hint" style={{ marginTop: 10, marginBottom: 0 }}>{message}</div>}
      </SettingsSection>
    </UiGroup>
  );
};
