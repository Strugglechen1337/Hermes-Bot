import React, { useEffect, useRef, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { type ImageKind, stylesFor } from "../../shared/imageStyles";
import { fetchImageJob, generatedImageUrl, startImageJob } from "../lib/imageGen";
import { Sheet } from "./Sheet";

interface ImageGenSheetProps {
  open: boolean;
  kind: ImageKind;
  title: string;
  /** Prefilled free text (bot name, group name, theme). */
  defaultSubject?: string;
  subjectLabel?: string;
  /** Receives the chosen picture (original PNG/JPEG from the server). */
  onPick: (image: Blob, info: { style: string; styleLabel: string; subject: string }) => Promise<void> | void;
  onClose: () => void;
}

export const ImageGenSheet: React.FC<ImageGenSheetProps> = ({
  open,
  kind,
  title,
  defaultSubject = "",
  subjectLabel = "Beschreibung (optional)",
  onPick,
  onClose,
}) => {
  const styles = stylesFor(kind);
  const [style, setStyle] = useState(styles[0]?.id || "");
  const [subject, setSubject] = useState(defaultSubject);
  const [busy, setBusy] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const jobRunIdRef = useRef(0);

  useEffect(() => {
    if (open) {
      jobRunIdRef.current += 1;
      setSubject(defaultSubject);
      setImages([]);
      setError(null);
      setBusy(false);
    }
    return () => {
      jobRunIdRef.current += 1;
    };
  }, [open, defaultSubject]);

  async function generate() {
    const runId = ++jobRunIdRef.current;
    setBusy(true);
    setError(null);
    setImages([]);
    try {
      const jobId = await startImageJob(kind, style, subject);
      if (jobRunIdRef.current !== runId) return;
      const started = Date.now();
      for (;;) {
        await new Promise((r) => setTimeout(r, 2500));
        if (jobRunIdRef.current !== runId) return;
        const job = await fetchImageJob(jobId);
        if (jobRunIdRef.current !== runId) return;
        if (job.status === "done") {
          setImages(job.images);
          break;
        }
        if (job.status === "error") {
          setError(job.error || "Es wurde kein Bild erzeugt.");
          break;
        }
        if (Date.now() - started > 240_000) {
          setError("Das dauert zu lange. Bitte später noch einmal versuchen.");
          break;
        }
      }
    } catch (err) {
      if (jobRunIdRef.current === runId) {
        setError(err instanceof Error ? err.message : "Bild-Erzeugung fehlgeschlagen.");
      }
    } finally {
      if (jobRunIdRef.current === runId) setBusy(false);
    }
  }

  async function choose(name: string) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(generatedImageUrl(name), { credentials: "same-origin" });
      if (!res.ok) throw new Error("Bild konnte nicht geladen werden.");
      await onPick(await res.blob(), {
        style,
        styleLabel: styles.find((x) => x.id === style)?.label || style,
        subject: subject.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bild konnte nicht übernommen werden.");
    } finally {
      setSaving(false);
    }
  }

  const tall = kind === "background";

  return (
    <Sheet open={open} onClose={() => (!busy && !saving ? onClose() : undefined)}>
      <div className="sheet-header">
        <h2 className="sheet-title">{title}</h2>
        <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose} disabled={saving}>
          <X size={20} />
        </button>
      </div>

      <div className="field">
        <label>Stil</label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {styles.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`btn sm ${style === s.id ? "primary" : ""}`}
              disabled={busy}
              onClick={() => setStyle(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label htmlFor="imggen-subject">{subjectLabel}</label>
        <input
          id="imggen-subject"
          className="input"
          value={subject}
          maxLength={120}
          disabled={busy}
          onChange={(e) => setSubject(e.target.value)}
          placeholder={tall ? "z. B. Regen über Neon-Stadt" : "z. B. Haarfarbe, Look, Stimmung"}
        />
      </div>

      <button type="button" className="btn primary full" disabled={busy || saving || !style} onClick={() => void generate()}>
        <Sparkles size={16} /> {busy ? "Erzeuge… (ca. 30–60 s)" : images.length ? "Neue Vorschläge" : "Bilder erzeugen"}
      </button>

      {error && (
        <div className="notice err" style={{ marginTop: 14 }}>
          <span>{error}</span>
        </div>
      )}

      {busy && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8, marginTop: 14 }}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton" style={{ aspectRatio: tall ? "9 / 16" : "1 / 1", borderRadius: 14, background: "rgba(255,255,255,0.06)" }} />
          ))}
        </div>
      )}

      {images.length > 0 && (
        <>
          <p className="settings-hint" style={{ marginTop: 14 }}>Tippe auf ein Bild, um es zu übernehmen.</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8 }}>
            {images.map((name) => (
              <button
                key={name}
                type="button"
                disabled={saving}
                onClick={() => void choose(name)}
                style={{ padding: 0, border: "1px solid var(--border-subtle)", borderRadius: 14, overflow: "hidden", background: "none" }}
                aria-label="Dieses Bild übernehmen"
              >
                <img
                  src={generatedImageUrl(name)}
                  alt=""
                  style={{ width: "100%", aspectRatio: tall ? "9 / 16" : "1 / 1", objectFit: "cover", display: "block" }}
                />
              </button>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
};
