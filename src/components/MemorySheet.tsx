import React, { useCallback, useEffect, useState } from "react";
import { Trash2, X } from "lucide-react";
import { ConfirmSheet } from "./ConfirmSheet";
import { Sheet } from "./Sheet";

type Target = "memory" | "user";
interface MemoryData {
  memory: string[];
  user: string[];
}

async function request(profile: string, body?: Record<string, unknown>): Promise<MemoryData> {
  const res = await fetch(body ? "/api/pocket/memory" : `/api/pocket/memory?profile=${encodeURIComponent(profile)}`, {
    method: body ? "POST" : "GET",
    credentials: "same-origin",
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile, ...body }) } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<MemoryData> & { detail?: string };
  if (!res.ok) throw new Error(data.detail || "Gedächtnis konnte nicht geladen werden.");
  return { memory: data.memory ?? [], user: data.user ?? [] };
}

/** What a bot remembers: its own notes and what it knows about the user. Single entries can be removed. */
export const MemorySheet: React.FC<{ peers?:string[]; open: boolean; profile: string; label: string; onClose: () => void }> = ({
  peers=[],
  open,
  profile,
  label,
  onClose,
}) => {
  const [data, setData] = useState<MemoryData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ target: Target; text: string | null } | null>(null);
  const [filter,setFilter]=useState("");
  const [notice,setNotice]=useState("");
  const [draft, setDraft] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await request(profile));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gedächtnis konnte nicht geladen werden.");
    }
  }, [profile]);

  useEffect(() => {
    if (open) {
      setData(null);
      void load();
    }
  }, [open, load]);

  async function confirmDelete() {
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      setData(
        await request(
          profile,
          pending.text === null
            ? { target: pending.target, action: "clear" }
            : { target: pending.target, action: "remove", text: pending.text }
        )
      );
      setPending(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Löschen fehlgeschlagen.");
      setPending(null);
      void load();
    } finally {
      setBusy(false);
    }
  }

  async function addEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim()) return;
    setBusy(true);
    setError(null);
    try {
      setData(await request(profile, { target: "user", action: "add", text: draft }));
      setDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Konnte nicht gespeichert werden.");
    } finally {
      setBusy(false);
    }
  }

  const section = (target: Target, title: string, hint: string, entries: string[]) => (
    <div style={{ marginTop: 16 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
        <strong style={{ fontSize: "0.92rem" }}>{title}</strong>
        {entries.length > 0 && (
          <button type="button" className="btn sm" disabled={busy} onClick={() => setPending({ target, text: null })}>
            Alles löschen
          </button>
        )}
      </div>
      <p className="settings-hint" style={{ margin: "2px 0 8px" }}>{hint}</p>
      {target === "user" && (
        <form onSubmit={(e) => void addEntry(e)} style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          <input
            className="input"
            style={{ flex: 1, minWidth: 0 }}
            placeholder={`Etwas merken lassen, z. B. „Kleidergröße 52/54"`}
            maxLength={400}
            value={draft}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" className="btn sm primary" disabled={busy || !draft.trim()}>
            Merken
          </button>
        </form>
      )}
      {entries.length === 0 ? (
        <div className="card" style={{ padding: "10px 12px", fontSize: "0.82rem", color: "var(--text-secondary)" }}>Noch nichts gemerkt.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {entries.filter(t=>t.toLowerCase().includes(filter.toLowerCase())).map((text) => (
            <div key={text} className="card" style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 12px" }}>
              <div style={{ flex: 1, minWidth: 0, fontSize: "0.85rem", lineHeight: 1.45, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{text}
              {!!peers.length && text.length<=400 && <select className="input" value="" disabled={busy} aria-label="Eintrag kopieren" onChange={async e=>{
                const bot=e.target.value;
                if(!bot || !confirm("Diesen Eintrag dauerhaft in das Nutzerwissen von "+bot+" kopieren?"))return;
                setBusy(true);setError(null);setNotice("");
                try {await request(bot,{target:"user",action:"add",text});setNotice("Eintrag für "+bot+" gespeichert.");}
                catch(err){setError(err instanceof Error?err.message:"Kopieren fehlgeschlagen.");}
                finally {setBusy(false);}
              }}><option value="">Kopie freigeben …</option>{peers.map(p=><option key={p}>{p}</option>)}</select>}</div>
              <button
                type="button"
                className="icon-btn ghost"
                aria-label="Diesen Eintrag löschen"
                disabled={busy}
                onClick={() => setPending({ target, text })}
              >
                <Trash2 size={15} style={{ color: "var(--status-err)" }} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <>
      <Sheet open={open} onClose={onClose}>
        <div className="sheet-header">
          <h2 className="sheet-title">Gedächtnis von {label}</h2>
          <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <p className="settings-hint">
          Das merkt sich {label} dauerhaft. Eine Löschung gilt ab dem nächsten neuen Chat, ein laufender Chat kennt den alten Stand noch.
          Vor jeder Löschung wird der alte Stand auf dem Server gesichert.
        </p>
        <input className="input" type="search" placeholder="Gedächtnis durchsuchen" value={filter} onChange={e=>setFilter(e.target.value)}/>
        {notice && <p role="status">{notice}</p>}
        {error && (
          <div className="notice err" style={{ marginTop: 12 }}>
            <span>{error}</span>
          </div>
        )}
        {!data && !error && <p className="settings-hint" style={{ marginTop: 14 }}>Lade…</p>}
        {data && (
          <>
            {section("user", "Was der Bot über dich weiß", "Dein Profil: Vorlieben, Gewohnheiten, Angaben zu dir.", data.user)}
            {section("memory", "Notizen des Bots", "Eigene Merkzettel des Bots: Abläufe, Orte, Regeln.", data.memory)}
          </>
        )}
      </Sheet>
      <ConfirmSheet
        open={pending !== null}
        title={pending?.text === null ? "Alles in diesem Bereich löschen?" : "Eintrag löschen?"}
        description={pending?.text === null ? `${label} vergisst alle Einträge dieses Bereichs.` : (pending?.text ?? "").slice(0, 240)}
        warning="Ein Backup des alten Stands bleibt auf dem Server."
        confirmLabel="Löschen"
        danger
        busy={busy}
        onCancel={() => setPending(null)}
        onConfirm={() => void confirmDelete()}
      />
    </>
  );
};
