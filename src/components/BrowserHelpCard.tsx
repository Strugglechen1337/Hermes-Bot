import { Check, Monitor, X } from "lucide-react";
import React, { useState } from "react";
import { fetchBrowserDesktop, type BrowserDesktopInfo } from "../lib/hermesApi";

interface BrowserHelpCardProps {
  profileName: string;
  botLabel: string;
  /** What the user should do there, in the bot's words. */
  hint: string;
  onOpen: (desktop: BrowserDesktopInfo) => void;
  /** Solved without opening the browser here (another device, already gone). */
  onDone: () => void;
  onClose: () => void;
}

/** A bot is stuck at something only a person may do (robot check, consent): take over its live browser. */
export const BrowserHelpCard: React.FC<BrowserHelpCardProps> = ({ profileName, botLabel, hint, onOpen, onDone, onClose }) => {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");

  async function open() {
    setOpening(true);
    setError("");
    // Asked at the moment of the tap: the browser may have been restarted since the bot wrote.
    const desktop = await fetchBrowserDesktop(profileName).catch(() => null);
    setOpening(false);
    if (desktop?.available && desktop.path && desktop.online !== false) onOpen(desktop);
    else setError("Der Browser ist gerade nicht erreichbar. Versuch es gleich noch einmal.");
  }

  return (
    <div className="prompt-card secret secret-card" role="region" aria-label="Hilfe im Browser nötig">
      <div className="secret-card-head">
        <span className="secret-card-icon" aria-hidden="true"><Monitor size={17} /></span>
        <div className="secret-card-title">
          <strong>{botLabel} braucht dich im Browser</strong>
          <span>{hint}</span>
        </div>
        <button type="button" className="prompt-card-dismiss" aria-label="Schließen" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      {error && <div className="secret-card-error" role="alert">{error}</div>}
      <button type="button" className="btn primary secret-card-save" disabled={opening} onClick={() => void open()}>
        <Monitor size={16} /> {opening ? "Öffne…" : "Browser übernehmen"}
      </button>
      <button type="button" className="btn secret-card-lookup" disabled={opening} onClick={onDone}>
        <Check size={15} /> Ist schon erledigt
      </button>
    </div>
  );
};
