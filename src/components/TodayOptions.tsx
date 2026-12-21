import { useState } from "react";
import { ArrowUpRight, Brain, LayoutPanelTop } from "lucide-react";
import type {
  HermesModelOptionProvider,
  HermesProfile,
} from "../../shared/types";
import { readPref, savePref } from "../lib/localOptions";
import { SettingsSection } from "./SettingsSection";
import { MemorySheet } from "./MemorySheet";
import { PushQuiet } from "./PushQuiet";
import { getBotVisual } from "../lib/botTheme";

export function AlertOptions() {
  const [mode, setMode] = useState(() => readPref("alerts", "sofort"));
  return (
    <div className="day-options">
      <label>
        Chat-Hinweise in der App
        <select
          className="input"
          value={mode}
          onChange={(e) => {
            setMode(e.target.value);
            savePref("alerts", e.target.value);
          }}
        >
          <option value="sofort">Sofort</option>
          <option value="bundle">Gebündelt nach 1 Minute</option>
          <option value="night">Nachtruhe von 22 bis 7 Uhr</option>
          <option value="silent">Still</option>
        </select>
      </label>
      <PushQuiet />
    </div>
  );
}

export function TodayOptions({
  providers,
  profiles,
}: {
  providers: HermesModelOptionProvider[];
  profiles: HermesProfile[];
}) {
  const [size, setSize] = useState(() => readPref("reading", "normal"));
  const [accent, setAccent] = useState(() => readPref("accent", "amber"));
  const [fold, setFold] = useState(() => readPref("fold") === "1");
  const [memory, setMemory] = useState("");
  const target = profiles.find((p) => p.name === memory);
  const [first, setFirst] = useState(() => readPref("landing", "today"));
  const [compact, setCompact] = useState(
    () => readPref("compact", "0") === "1",
  );
  return (
    <>
      <SettingsSection
        title="Startseite & Ansicht"
        icon={<LayoutPanelTop size={17} />}
        status={first === "bots" ? "Bots" : "Heute"}
      >
        <div className="day-options">
          <label>
            Beim Öffnen anzeigen
            <select
              className="input"
              value={first}
              onChange={(e) => {
                setFirst(e.target.value);
                savePref("landing", e.target.value);
              }}
            >
              <option value="today">Heute</option>
              <option value="bots">Bots</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={compact}
              onChange={(e) => {
                setCompact(e.target.checked);
                savePref("compact", e.target.checked ? "1" : "0");
                document.documentElement.classList.toggle(
                  "compact",
                  e.target.checked,
                );
              }}
            />{" "}
            Kompaktmodus
          </label>
          <label>Schrift im Chat
            <select className="input" value={size} onChange={e => {
              setSize(e.target.value);
              savePref("reading", e.target.value);
              document.documentElement.dataset.reading = e.target.value;
            }}>
              <option value="normal">Standard</option>
              <option value="large">Groß</option>
              <option value="xl">Sehr groß</option>
            </select>
          </label>
          <label>Akzentfarbe
            <select className="input" value={accent} onChange={e => {
              setAccent(e.target.value);
              savePref("accent", e.target.value);
              document.documentElement.dataset.accent = e.target.value;
            }}>
              <option value="amber">Bernstein</option>
              <option value="mint">Minze</option>
              <option value="sky">Himmelblau</option>
              <option value="lilac">Flieder</option>
            </select>
          </label>
          <label><input type="checkbox" checked={fold} onChange={e => {
            setFold(e.target.checked);
            savePref("fold", e.target.checked ? "1" : "0");
          }}/> Lange Antworten einklappen</label>
        </div>
      </SettingsSection>
      <SettingsSection title="Modelle & Gedächtnis" icon={<Brain size={17} />}>
        <div className="day-options">
          {providers.length > 0 && (
            <details>
              <summary>Modellverfügbarkeit</summary>
              {providers.map((v) => (
                <p key={v.slug}>
                  {v.name || v.slug}
                  <small>
                    {v.authenticated === false
                      ? "Anmeldung fehlt"
                      : (v.total_models ?? v.models?.length ?? 0) +
                        " Modelle im Katalog"}
                    {!!v.unavailable_models?.length &&
                      " · nicht verfügbar: " + v.unavailable_models.join(", ")}
                  </small>
                </p>
              ))}
            </details>
          )}
          {profiles.map((p) => (
            <button
              key={p.name}
              className="task-row"
              onClick={() => setMemory(p.name)}
            >
              <span className="task-row-main">
                <strong>{getBotVisual(p).label}</strong>
                <small>
                  {(typeof p.model === "string" && p.model) || "Standardmodell"}
                </small>
              </span>
              <ArrowUpRight size={16} />
            </button>
          ))}
        </div>
      </SettingsSection>
      {target && (
        <MemorySheet
          key={target.name}
          open
          profile={target.name}
          label={getBotVisual(target).label}
          onClose={() => setMemory("")}
          peers={profiles
            .filter((p) => p.name !== target.name)
            .map((p) => p.name)}
        />
      )}
    </>
  );
}
