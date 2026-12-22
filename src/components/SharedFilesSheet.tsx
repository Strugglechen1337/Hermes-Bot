import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Download, File as FileIcon, Folder, FolderPlus, Trash2, Upload, X } from "lucide-react";
import {
  fetchSharedFiles,
  searchSharedFiles,
  type SharedSearchHitDto,
  sharedFileUrl,
  sharedFilesAction,
  uploadSharedFile,
  type SharedFileEntry,
} from "../lib/hermesApi";
import { formatRelativeTime } from "../lib/format";
import { Sheet } from "./Sheet";
import { TextFileViewer, shareOrSaveLocalMedia } from "./SafeMarkdown";

interface SharedFilesSheetProps {
  open: boolean;
  onClose: () => void;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function safeName(name: string): string {
  return name.replace(/[<>:"|?*\\/\u0000-\u001f]/g, "_").replace(/^\.+/, "").slice(0, 120) || "datei";
}

export const SharedFilesSheet: React.FC<SharedFilesSheetProps> = ({ open, onClose }) => {
  const [folder, setFolder] = useState("");
  const [entries, setEntries] = useState<SharedFileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ name: string; text: string } | null>(null);
  const [searchText, setSearchText] = useState("");
  const [hits, setHits] = useState<SharedSearchHitDto[] | null>(null);

  useEffect(() => {
    const q = searchText.trim();
    if (q.length < 2) {
      setHits(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchSharedFiles(q)
        .then((r) => {
          if (!cancelled) setHits(r);
        })
        .catch(() => {
          if (!cancelled) setHits([]);
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchText]);

  const openFile = async (entry: SharedFileEntry) => {
    setError(null);
    try {
      if (/\.(md|txt|csv|json)$/i.test(entry.name)) {
        const res = await fetch(sharedFileUrl(entry.path), { credentials: "same-origin" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setViewer({ name: entry.name, text: await res.text() });
      } else {
        await shareOrSaveLocalMedia(sharedFileUrl(entry.path), entry.name);
      }
    } catch {
      setError("Datei konnte nicht geöffnet werden.");
    }
  };
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Only the newest request counts, and an upload that ends later refreshes the folder shown by then.
  const loadSeqRef = useRef(0);
  const folderRef = useRef(folder);
  folderRef.current = folder;
  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const list = await fetchSharedFiles(folderRef.current);
      if (seq === loadSeqRef.current) setEntries(list);
    } catch (e) {
      if (seq === loadSeqRef.current) setError(e instanceof Error ? e.message : "Ordner konnte nicht geladen werden.");
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setEntries([]);
    if (open) void load();
  }, [open, folder, load]);

  const join = (name: string) => (folder ? `${folder}/${name}` : name);

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        await uploadSharedFile(join(safeName(file.name)), file);
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Hochladen fehlgeschlagen.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleNewFolder = async () => {
    const name = window.prompt("Name des neuen Ordners");
    if (!name?.trim()) return;
    try {
      await sharedFilesAction("mkdir", join(safeName(name.trim())));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ordner konnte nicht angelegt werden.");
    }
  };

  const handleDelete = async (path: string) => {
    setConfirmDelete(null);
    try {
      await sharedFilesAction("delete", path);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Löschen fehlgeschlagen.");
    }
  };

  const parts = folder ? folder.split("/") : [];

  return (
    <Sheet open={open} onClose={onClose}>
      <div className="sheet-header">
        <h2 className="sheet-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Folder size={18} />
          Gemeinsamer Ordner
        </h2>
        <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
          <X size={20} />
        </button>
      </div>

      <p className="muted" style={{ margin: "0 0 10px", fontSize: 13 }}>
        Alle deine Bots können hier lesen und ablegen (Ordner <code>~/hermes-shared</code>). Lege keine privaten
        oder geheimen Sachen hinein.
      </p>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <button type="button" className="btn primary" disabled={busy} onClick={() => inputRef.current?.click()}>
          <Upload size={16} /> {busy ? "Lädt…" : "Hochladen"}
        </button>
        <button type="button" className="btn" onClick={() => void handleNewFolder()}>
          <FolderPlus size={16} /> Neuer Ordner
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => void handleUpload(e.target.files)}
        />
      </div>

      <input
        type="search"
        className="input"
        style={{ marginBottom: 10 }}
        placeholder="Dateien und Inhalte suchen"
        aria-label="Im gemeinsamen Ordner suchen"
        value={searchText}
        onChange={(e) => setSearchText(e.target.value)}
      />

      {hits !== null && (
        <div className="task-list" style={{ marginBottom: 10 }}>
          {hits.length === 0 && <p className="muted">Nichts gefunden.</p>}
          {hits.map((h) => (
            <button
              key={h.path}
              type="button"
              className="task-row"
              onClick={() => {
                if (h.type === "dir") {
                  setSearchText("");
                  setFolder(h.path);
                } else {
                  void openFile(h);
                }
              }}
            >
              <span className="task-row-main">
                <span className="task-row-title">{h.name}</span>
                <span className="task-row-sub">
                  {h.path.includes("/") ? h.path.slice(0, h.path.lastIndexOf("/")) : "Hauptordner"}
                  {h.match === "text" && h.snippet ? ` · „…${h.snippet}…“` : ""}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      {hits === null && folder && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8, fontSize: 13 }}>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Eine Ebene hoch"
            onClick={() => setFolder(parts.slice(0, -1).join("/"))}
          >
            <ArrowLeft size={16} />
          </button>
          <span className="muted">/ {parts.join(" / ")}</span>
        </div>
      )}

      {error && <p className="error-text">{error}</p>}
      {hits === null && loading && entries.length === 0 && <p className="muted">Lädt…</p>}
      {hits === null && !loading && entries.length === 0 && !error && (
        <p className="muted">Noch leer. Lade etwas hoch oder bitte einen Bot, etwas abzulegen.</p>
      )}

      {hits === null && (
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
        {entries.map((entry) => (
          <li
            key={entry.path}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "8px 10px",
              borderRadius: 12,
              background: "var(--surface-2, rgba(127,127,127,0.1))",
            }}
          >
            {entry.type === "dir" ? <Folder size={18} /> : <FileIcon size={18} />}
            {entry.type === "dir" ? (
              <button
                type="button"
                className="link-btn"
                style={{ flex: 1, textAlign: "left", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                onClick={() => setFolder(entry.path)}
              >
                {entry.name}
              </button>
            ) : (
              <button
                type="button"
                className="link-btn"
                style={{ flex: 1, minWidth: 0, textAlign: "left", textDecoration: "none", color: "inherit", background: "transparent", border: 0, padding: 0 }}
                onClick={() => void openFile(entry)}
              >
                <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{entry.name}</span>
                <span className="muted" style={{ display: "block", fontSize: 12 }}>
                  {formatSize(entry.size)} · {formatRelativeTime(entry.modified)}
                </span>
              </button>
            )}
            {entry.type === "file" && (
              <button
                type="button"
                className="icon-btn ghost"
                aria-label={`${entry.name} teilen oder sichern`}
                onClick={() => {
                  setError(null);
                  void shareOrSaveLocalMedia(sharedFileUrl(entry.path), entry.name).catch(() =>
                    setError("Datei konnte nicht geladen werden.")
                  );
                }}
              >
                <Download size={16} />
              </button>
            )}
            {confirmDelete === entry.path ? (
              <button type="button" className="btn danger" onClick={() => void handleDelete(entry.path)}>
                Wirklich?
              </button>
            ) : (
              <button
                type="button"
                className="icon-btn ghost"
                aria-label={`${entry.name} löschen`}
                onClick={() => setConfirmDelete(entry.path)}
              >
                <Trash2 size={16} />
              </button>
            )}
          </li>
        ))}
      </ul>
      )}
      {viewer && <TextFileViewer filename={viewer.name} text={viewer.text} onClose={() => setViewer(null)} />}
    </Sheet>
  );
};
