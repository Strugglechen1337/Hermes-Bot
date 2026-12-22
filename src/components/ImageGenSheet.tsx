import React, { useEffect, useRef, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { type ImageKind, stylesFor } from "../../shared/imageStyles";
import { fetchImageJob, generatedImageUrl, imageProgress, imageSlot, startImageJob } from "../lib/imageGen";
import { Sheet } from "./Sheet";

const VARIANTS = 3;
const SLOW_MS = 60_000;

/** Bar and count while the pictures are being made. */
const ImageGenProgress: React.FC<{ ready: number }> = ({ ready }) => {
  const [started] = useState(() => Date.now());
  const [now, setNow] = useState(started);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);
  const share = imageProgress(now - started, ready, VARIANTS);
  return (
    <div className="imggen-progress">
      <div className="imggen-progress-text">
        <span>{now - started > SLOW_MS ? "Dauert etwas länger als sonst…" : "Bilder entstehen…"}</span>
        <span role="status">{ready > 0 ? `${ready} von ${VARIANTS} fertig` : "ca. 30–60 s"}</span>
      </div>
      <div
        className="imggen-bar"
        role="progressbar"
        aria-label="Bilder entstehen"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)}
      >
        <span style={{ transform: `scaleX(${share.toFixed(3)})` }} />
      </div>
    </div>
  );
};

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
      const jobId = await startImageJob(kind, style, subject, VARIANTS);
      if (jobRunIdRef.current !== runId) return;
      const started = Date.now();
      for (;;) {
        await new Promise((r) => setTimeout(r, 2500));
        if (jobRunIdRef.current !== runId) return;
        const job = await fetchImageJob(jobId);
        if (jobRunIdRef.current !== runId) return;
        setImages(job.images);
        if (job.status === "done") break;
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
  // While the job runs every picture has its fixed place; afterwards only the ones that worked out are left.
  const tiles = busy
    ? Array.from({ length: VARIANTS }, (_, slot) => images.find((name) => imageSlot(name) === slot) ?? null)
    : images;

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

      {busy ? (
        <ImageGenProgress ready={images.length} />
      ) : (
        <button type="button" className="btn primary full" disabled={saving || !style} onClick={() => void generate()}>
          <Sparkles size={16} /> {images.length ? "Neue Vorschläge" : "Bilder erzeugen"}
        </button>
      )}

      {error && (
        <div className="notice err" style={{ marginTop: 14 }}>
          <span>{error}</span>
        </div>
      )}

      {tiles.length > 0 && (
        <div className={`imggen-grid${tall ? " tall" : ""}`}>
          {tiles.map((name, slot) =>
            name ? (
              <button
                key={name}
                type="button"
                className="imggen-tile"
                disabled={saving}
                onClick={() => void choose(name)}
                aria-label="Dieses Bild übernehmen"
              >
                <img
                  src={generatedImageUrl(name)}
                  alt=""
                  onLoad={(e) => e.currentTarget.classList.add("loaded")}
                  onError={(e) => e.currentTarget.classList.add("loaded")}
                />
              </button>
            ) : (
              <div key={`slot-${slot}`} className="imggen-tile" aria-hidden="true" />
            )
          )}
        </div>
      )}
      {tiles.length > 0 && (
        <p className="settings-hint imggen-hint">
          {images.length > 0 ? "Tippe auf ein Bild, um es zu übernehmen." : "Jedes Bild erscheint, sobald es fertig ist."}
        </p>
      )}
    </Sheet>
  );
};
