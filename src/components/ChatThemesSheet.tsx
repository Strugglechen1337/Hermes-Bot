import React, { useEffect, useState } from "react";
import { Check, Plus, Trash2, X } from "lucide-react";
import { fetchServerUiPreferences, updateServerUiPreferences } from "../lib/hermesApi";
import { clearGroupAvatar, groupAvatarUrl, refreshGroupAvatars, saveGroupAvatar, useGroupAvatars } from "../lib/groupAvatars";
import { cropToJpeg } from "../lib/imageGen";
import { CHAT_BG_ID } from "./ChatBackground";
import { usePictureWindow } from "../lib/resumePoint";
import { ImageGenSheet } from "./ImageGenSheet";
import { Sheet } from "./Sheet";

type Theme = { id: string; name: string };
const themeKey = (id: string) => `bg:${id}`;

/** Saved chat wallpapers: switch between them, make new ones with AI, delete old ones. */
export const ChatThemesSheet: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const [themes, setThemes] = useState<Theme[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gen, setGen] = usePictureWindow("background");
  const versions = useGroupAvatars([CHAT_BG_ID, ...themes.map((t) => themeKey(t.id))]);
  const hasActive = Boolean(versions[CHAT_BG_ID]);

  useEffect(() => {
    if (!open) return;
    void fetchServerUiPreferences()
      .then((p) => {
        setThemes(p.chatThemes || []);
        setActiveId(p.activeChatTheme ?? null);
      })
      .catch(() => undefined);
  }, [open]);

  async function saveThemes(next: Theme[]) {
    setThemes(next);
    await updateServerUiPreferences({ chatThemes: next });
  }

  async function activate(t: Theme | null) {
    setBusy(true);
    setError(null);
    try {
      if (!t) {
        await clearGroupAvatar(CHAT_BG_ID);
      } else {
        const res = await fetch(groupAvatarUrl(themeKey(t.id), versions[themeKey(t.id)] || 0), { credentials: "same-origin" });
        if (!res.ok) throw new Error("Hintergrund konnte nicht geladen werden.");
        await saveGroupAvatar(CHAT_BG_ID, await res.blob());
      }
      setActiveId(t?.id ?? null);
      await updateServerUiPreferences({ activeChatTheme: t?.id ?? null });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Wechseln fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(t: Theme) {
    setBusy(true);
    setError(null);
    try {
      await clearGroupAvatar(themeKey(t.id));
      await saveThemes(themes.filter((x) => x.id !== t.id));
      if (activeId === t.id) await activate(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Löschen fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  }

  const tile: React.CSSProperties = {
    position: "relative",
    aspectRatio: "9 / 16",
    borderRadius: 14,
    overflow: "hidden",
    border: "1px solid var(--border-subtle)",
    padding: 0,
    background: "rgba(255,255,255,0.05)",
    color: "inherit",
  };

  return (
    <>
      <Sheet open={open && !gen} onClose={() => (!busy ? onClose() : undefined)}>
        <div className="sheet-header">
          <h2 className="sheet-title">Chat-Hintergründe</h2>
          <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 10 }}>
          <button type="button" style={{ ...tile, outline: !hasActive ? "2px solid var(--accent, #f59e0b)" : "none" }} disabled={busy} onClick={() => void activate(null)}>
            <span style={{ display: "grid", placeItems: "center", height: "100%", fontSize: 13 }}>Standard{!hasActive ? " ✓" : ""}</span>
          </button>
          {themes.map((t) => {
            const v = versions[themeKey(t.id)];
            const on = hasActive && activeId === t.id;
            return (
              <div key={t.id} style={{ position: "relative" }}>
                <button type="button" style={{ ...tile, width: "100%", outline: on ? "2px solid var(--accent, #f59e0b)" : "none" }} disabled={busy || !v} onClick={() => void activate(t)} aria-label={`Hintergrund ${t.name} verwenden`}>
                  {v ? <img src={groupAvatarUrl(themeKey(t.id), v)} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /> : null}
                  <span style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "14px 6px 5px", fontSize: 11, textAlign: "left", background: "linear-gradient(transparent, rgba(0,0,0,0.7))", color: "#fff" }}>
                    {on && <Check size={11} style={{ verticalAlign: "-1px" }} />} {t.name}
                  </span>
                </button>
                <button type="button" aria-label={`${t.name} löschen`} disabled={busy} onClick={() => void remove(t)} style={{ position: "absolute", top: 4, right: 4, width: 26, height: 26, borderRadius: 13, border: "none", background: "rgba(0,0,0,0.55)", color: "#fff", display: "grid", placeItems: "center" }}>
                  <Trash2 size={13} />
                </button>
              </div>
            );
          })}
          {themes.length < 12 && (
            <button type="button" style={tile} disabled={busy} onClick={() => setGen(true)}>
              <span style={{ display: "grid", placeItems: "center", height: "100%", gap: 4, fontSize: 13 }}>
                <Plus size={22} />
                Neu erzeugen
              </span>
            </button>
          )}
        </div>
        {error && (
          <div className="notice err" style={{ marginTop: 14 }}>
            <span>{error}</span>
          </div>
        )}
      </Sheet>

      {gen && (
        <ImageGenSheet
          open
          owner="background"
          ownerName="den Chat-Hintergrund"
          kind="background"
          title="Neuen Hintergrund erzeugen"
          subjectLabel="Motiv / Stimmung (optional)"
          onClose={() => setGen(false)}
          onPick={async (blob, info) => {
            // The saved list, not the one shown: right after a restart that may still be empty, and saving it would
            // drop all other backgrounds.
            const { chatThemes } = await fetchServerUiPreferences();
            const jpeg = await cropToJpeg(blob, 720, 1280, 0.72);
            const id = Math.random().toString(36).slice(2, 10).padEnd(8, "0");
            await saveGroupAvatar(themeKey(id), jpeg);
            const name = (info.subject ? `${info.styleLabel}: ${info.subject}` : info.styleLabel).slice(0, 40);
            const next = [...chatThemes, { id, name }];
            await saveThemes(next);
            await saveGroupAvatar(CHAT_BG_ID, jpeg);
            setActiveId(id);
            await updateServerUiPreferences({ activeChatTheme: id });
            void refreshGroupAvatars([CHAT_BG_ID, ...next.map((t) => themeKey(t.id))]);
          }}
        />
      )}
    </>
  );
};
