import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { fetchUsage, type UsageRowDto } from "../lib/hermesApi";
import {deliveryStats} from "../lib/deliveryStats";
import { readPref, savePref } from "../lib/localOptions";
import { Sheet } from "./Sheet";

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(".", ",")} Mio.`;
  if (n >= 1_000) return `${Math.round(n / 1_000)} Tsd.`;
  return String(n);
}

const RANGES: [number, string][] = [
  [1, "24 Std."],
  [7, "7 Tage"],
  [30, "30 Tage"],
];

/** How much each bot has worked lately (tokens from Hermes' session counters; routines and helpers count too). */
export const UsageSheet: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const stats=deliveryStats();
  const [limits,setLimits]=useState<Record<number,string>>(()=>({1:readPref("limit1"),30:readPref("limit30")}));
  const [days, setDays] = useState(7);
  const [rows, setRows] = useState<UsageRowDto[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setRows(null);
    setError(false);
    void fetchUsage(days)
      .then((r) => {
        if (!cancelled) setRows(r);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, days]);

  const total = (r: UsageRowDto) => r.inputTokens + r.outputTokens;
  const max = Math.max(1, ...(rows || []).map(total));
  const sum = (rows || []).reduce((a, r) => a + total(r), 0);
  const cost = (rows || []).reduce((a, r) => a + r.costUsd, 0);

  return (
    <Sheet open={open} onClose={onClose}>
      <div className="sheet-header">
        <h2 className="sheet-title">Verbrauch</h2>
        <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      {stats.total>0 && <p className="settings-hint">Letzte {stats.total} direkte Sendungen · {stats.reply && "Ø "+stats.reply+" s bis zur Antwort · "} {stats.failed} Fehler {stats.mean!==null && "· Ø "+stats.mean+" ms bis zur Gateway-Bestätigung"}</p>}
      {days!==7 && <label>Warnschwelle in USD für {days===1?"24 Stunden":"30 Tage"}
        <input type="number" className="input" step="0.01" min="0" placeholder="Keine Warnschwelle" value={limits[days]} onChange={e=>{
          setLimits({...limits,[days]:e.target.value});savePref("limit"+days,e.target.value);
        }}/>
        {rows && Number(limits[days])>0 && <p role="status">{cost>=Number(limits[days])?"Budget erreicht":(Number(limits[days])-cost).toFixed(2)+" USD verbleibend"} · nur erfasste Kosten, kein Ausgabenstopp</p>}
      </label>}
      <div className="sound-seg" role="group" aria-label="Zeitraum">
        {RANGES.map(([d, label]) => (
          <button key={d} type="button" className={days === d ? "on" : ""} onClick={() => setDays(d)}>
            {label}
          </button>
        ))}
      </div>
      {error && <p className="settings-hint" style={{ marginTop: 14 }}>Verbrauch konnte nicht geladen werden.</p>}
      {rows === null && !error && <p className="settings-hint" style={{ marginTop: 14 }}>Lädt…</p>}
      {rows !== null && (
        <>
          <div className="usage-total">
            <strong>{formatTokens(sum)}</strong> Tokens insgesamt
            {cost > 0 ? ` · etwa ${cost.toFixed(2).replace(".", ",")} $` : ""}
          </div>
          {rows.length === 0 ? (
            <p className="settings-hint">In diesem Zeitraum war nichts los.</p>
          ) : (
            <div className="usage-list">
              {rows.map((r) => (
                <div key={r.profile || "private"} className="usage-row">
                  <div className="usage-row-head">
                    <span className="usage-name">{r.label}</span>
                    <span className="usage-num">{formatTokens(total(r))}</span>
                  </div>
                  <div className="usage-bar" aria-hidden="true">
                    <span style={{ width: `${Math.max(2, Math.round((total(r) / max) * 100))}%` }} />
                  </div>
                  {typeof r.routineTokens === "number" && total(r) > 0 && (
                    <div className="usage-split">
                      Chats {formatTokens(Math.max(0, total(r) - r.routineTokens))} · Routinen {formatTokens(r.routineTokens)}
                    </div>
                  )}
                  <div className="usage-sub">
                    {r.sessions} {r.sessions === 1 ? "Sitzung" : "Sitzungen"} · gelesen {formatTokens(r.inputTokens)} · geschrieben {formatTokens(r.outputTokens)}
                    {r.costUsd > 0 ? ` · ${r.costUsd.toFixed(2).replace(".", ",")} $` : ""}
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="settings-footnote" style={{ textAlign: "left" }}>
            Zählt Chats, Routinen und Hilfs-Agenten. Beim Abo (ohne Preis pro Token) fehlt der Dollar-Betrag.
          </p>
        </>
      )}
    </Sheet>
  );
};
