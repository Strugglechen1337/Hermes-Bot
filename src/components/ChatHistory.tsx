import { useEffect, useState } from "react";
import { MoreHorizontal, Trash2 } from "lucide-react";
import type { HermesSessionSummary as Session } from "../../shared/types";
import { formatRelativeTime } from "../lib/format";
import { groupSessionsByDay } from "../lib/sessionGroups";

export function archiveKey(account: string | undefined, profile: string, privateBot = false) {
  return account && !privateBot ? "hp.archive.v1." + JSON.stringify([account, profile]) : "";
}

function read(scope: string) {
  if (!scope) return new Set<string>();
  const ids = JSON.parse(localStorage.getItem(scope) ?? "[]");
  if (!Array.isArray(ids) || !ids.every(id => typeof id === "string")) throw Error("archive");
  return new Set<string>(ids);
}

function write(scope: string, ids: Set<string>) {
  if (ids.size) localStorage.setItem(scope, JSON.stringify([...ids]));
  else localStorage.removeItem(scope);
}

export function forgetSession(scope: string, id: string) {
  try {
    const ids = read(scope);
    if (ids.delete(id)) write(scope, ids);
  } catch { /* The server deletion already succeeded. */ }
}

type Props = {
  scope: string;
  sessions: Session[];
  canonicalTitle: string;
  activeId: string | null;
  onOpen: (s: Session) => void;
  onDelete: (s: Session) => void;
};

export function ChatHistory({scope, sessions, canonicalTitle, activeId, onOpen, onDelete}: Props) {
  const [query, setQuery] = useState("");
  const [archive, setArchive] = useState(false);
  const [actions, setActions] = useState("");
  const [ids, setIds] = useState(new Set<string>());
  const [error, setError] = useState("");
  useEffect(() => {
    function refresh() {
      try { setIds(read(scope)); setError(""); }
      catch { setError("Lokales Archiv derzeit nicht verfügbar."); }
    }
    function sync(event: StorageEvent) {
      if (!event.key || event.key === scope) refresh();
    }
    refresh();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [scope, sessions]);

  function toggle(id: string) {
    try {
      const next = read(scope);
      if (archive) next.delete(id);
      else next.add(id);
      write(scope, next);
      setIds(next);
      setActions("");
      setError("");
      if (!next.size) setArchive(false);
      if (archive && !known.has(id)) onOpen({id});
    } catch { setError("Archivänderung konnte auf diesem Gerät nicht gespeichert werden."); }
  }

  const title = (s: Session) => s.title?.trim() === canonicalTitle
    ? "Hauptchat" : s.title?.trim() || "Chat " + s.id.slice(0, 8);
  const term = query.trim().toLowerCase();
  const known = new Map(sessions.map(s => [s.id, s]));
  const list: Session[] = archive
    ? [...ids].map(id => known.get(id) ?? {id})
    : sessions.filter(s => !ids.has(s.id));
  const results = list.filter(s => [title(s), s.preview].join(" ").toLowerCase().includes(term));
  return (
    <>
      <div className="history-tools">
        <input type="search" className="input" placeholder="Titel oder Vorschau" aria-label="Chats filtern"
          value={query} onChange={e => setQuery(e.target.value)}/>
        {scope && (ids.size > 0 || archive) && (
          <button type="button" className="btn sm" onClick={() => {
            setArchive(!archive); setQuery(""); setActions("");
          }}>{archive ? "Zurück" : "Archiv (" + ids.size + ")"}</button>
        )}
      </div>
      {archive && <p className="settings-hint">Archiv auf diesem Gerät · Die Chats bleiben in Hermes gespeichert.</p>}
      {error && <p role="alert">{error}</p>}
      {!results.length && <p className="settings-hint">{term ? "Keine passenden Chats." : "Keine Chats in dieser Ansicht."}</p>}
      <div className="history-groups">
        {groupSessionsByDay(results).map(group => (
          <section key={group.label}>
            <div className="task-section-title">{group.label}</div>
            <div className="task-list">
              {group.items.map(s => {
                const current = s.id === activeId;
                const expanded = actions === s.id;
                return (
                  <div key={s.id}>
                    <div className={"history-row" + (current ? " current" : "")}>
                      <button type="button" className="history-row-main" onClick={() => onOpen(s)}>
                        <span className="history-row-title">{title(s)}</span>
                        <span className="history-row-sub">
                          {known.has(s.id) ? (s.message_count ? s.message_count + " Nachrichten" : "leer") : "Älterer Chat"}
                          {s.last_active ? " · " + formatRelativeTime(s.last_active) : ""}
                        </span>
                      </button>
                      {current && <span className="pill ok">Offen</span>}
                      <button type="button" className="icon-btn ghost" aria-label={"Aktionen für " + title(s)}
                        aria-expanded={expanded} onClick={() => setActions(expanded ? "" : s.id)}>
                        <MoreHorizontal size={18}/>
                      </button>
                    </div>
                    {expanded && <div className="history-actions">
                      {scope && (archive || (!current && s.title?.trim() !== canonicalTitle)) &&
                        <button className="btn sm" type="button" onClick={() => toggle(s.id)}>
                          {archive ? "Wiederherstellen" : "Lokal archivieren"}
                        </button>}
                      {known.has(s.id) && <button className="btn sm ghost remove" type="button" onClick={() => onDelete(s)}>
                        <Trash2 size={15}/> Chat löschen
                      </button>}
                    </div>}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
