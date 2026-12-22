import React, { useEffect, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { type ImageKind, maxSubject, OWN_STYLE, stylesFor } from "../../shared/imageStyles";
import { generatedImageUrl, imageProgress, imageSlot, muteImageJob, startImageJob } from "../lib/imageGen";
import { followImageJob, IMAGE_JOB_REPLACED, type ImageJob, loadImageJob, newImageJob, saveImageJob } from "../lib/imageJobs";
import { clearImageNotifications, isPushActiveHere } from "../lib/pushClient";
import { setWantedImage, useResumePoint } from "../lib/resumePoint";
import { Sheet } from "./Sheet";

const VARIANTS = 3;
const SLOW_MS = 60_000;
const IMAGE_RETRY_MS = 2_000;
const IMAGE_RETRIES = 5;

/** Bar and count while the pictures are being made, counted from the moment they were asked for. */
const ImageGenProgress: React.FC<{ since: number; ready: number; offline: boolean }> = ({ since, ready, offline }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);
  const share = imageProgress(now - since, ready, VARIANTS);
  return (
    <div className="imggen-progress">
      <div className="imggen-progress-text">
        <span>
          {offline ? "Warte auf Verbindung…" : now - since > SLOW_MS ? "Dauert etwas länger als sonst…" : "Bilder entstehen…"}
        </span>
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

/** A finished picture. When locking the phone cut off its download, it is loaded again. */
const GeneratedImage: React.FC<{ name: string }> = ({ name }) => {
  const [attempt, setAttempt] = useState(0);
  const [failedAttempt, setFailedAttempt] = useState(-1);
  const [loaded, setLoaded] = useState(false);
  const failed = failedAttempt === attempt;
  useEffect(() => {
    if (loaded) return;
    const again = () => {
      if (document.visibilityState !== "hidden") setAttempt((n) => n + 1);
    };
    const timer = failed && attempt < IMAGE_RETRIES ? window.setTimeout(again, IMAGE_RETRY_MS) : 0;
    document.addEventListener("visibilitychange", again);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [loaded, failed, attempt]);
  return (
    <img
      key={attempt}
      src={generatedImageUrl(name)}
      alt=""
      className={loaded || (failed && attempt >= IMAGE_RETRIES) ? "loaded" : undefined}
      onLoad={() => setLoaded(true)}
      onError={() => setFailedAttempt(attempt)}
    />
  );
};

interface ImageGenSheetProps {
  open: boolean;
  /** Whose picture it is: "avatar:<bot>", "group:<room>" or "background". Its last pictures are remembered under this. */
  owner: string;
  /** What the notification calls it: "Bilder für <ownerName>". */
  ownerName: string;
  /** Private bot: what was typed is not stored, the window never opens by itself, and no notification is sent. */
  discreet?: boolean;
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
  owner,
  ownerName,
  discreet = false,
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
  /** The pictures this window shows; `isNew` until the server has been asked for them. */
  const [run, setRun] = useState<{ job: ImageJob; isNew: boolean } | null>(null);
  const [since, setSince] = useState(0);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  /** Assumed until the server has answered. */
  const [notify, setNotify] = useState(true);
  const [images, setImages] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const remember = (job: ImageJob | null) => saveImageJob(owner, job && discreet ? { ...job, subject: "" } : job);
  const show = (job: ImageJob | null, isNew: boolean) => {
    setRun(job && { job, isNew });
    setSince(job?.startedAt ?? 0);
    setImages(job?.images ?? []);
    setBusy(Boolean(job && !job.images));
    setOffline(false);
    setNotify(true);
    setError(null);
  };

  // Every opening goes on with the last pictures, whether the window was closed, the phone locked or the app reloaded.
  useEffect(() => {
    if (!open) {
      setRun(null);
      return;
    }
    setWantedImage(null);
    const load = () => {
      const last = loadImageJob(owner);
      show(last, false);
      setSubject(last?.subject ?? defaultSubject);
      if (styles.some((s) => s.id === last?.style)) setStyle(last!.style);
    };
    load();
    // A tapped notification can bring other pictures here while the window is open.
    const onReplaced = (e: Event) => {
      if ((e as CustomEvent<string>).detail === owner) load();
    };
    window.addEventListener(IMAGE_JOB_REPLACED, onReplaced);
    return () => window.removeEventListener(IMAGE_JOB_REPLACED, onReplaced);
    // defaultSubject only fills the field on opening
  }, [open, owner]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || !run || run.job.images) return;
    const { job, isNew } = run;
    return followImageJob(
      job,
      (news) => {
        setImages(news.images);
        setBusy(news.running);
        setOffline(Boolean(news.offline));
        if (news.running && !news.offline) setNotify(Boolean(news.notify));
        if (!news.running) void clearImageNotifications(owner);
        setError(news.error ?? null);
        if (news.over) {
          remember(null);
          setRun(null);
        } else if (!news.running && !news.error) remember({ ...job, images: news.images });
      },
      isNew
        ? (signal) =>
            startImageJob(
              {
                id: job.id,
                kind,
                style: job.style,
                subject: job.subject ?? "",
                count: VARIANTS,
                ...(discreet ? {} : { owner, name: ownerName }),
              },
              signal
            )
        : undefined
    );
  }, [open, run]); // eslint-disable-line react-hooks/exhaustive-deps

  useResumePoint(open && run && !discreet ? { image: owner } : null);

  function generate() {
    const job = newImageJob(style, subject);
    remember(job);
    show(job, true);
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
      if (busy && run) void muteImageJob(run.job.id);
      remember(null);
      onClose();
    } catch (err) {
      // fetch reports a cut connection as a TypeError with an English text
      if (err instanceof TypeError) setError("Keine Verbindung. Tippe gleich noch einmal auf das Bild.");
      else setError(err instanceof Error ? err.message : "Bild konnte nicht übernommen werden.");
    } finally {
      setSaving(false);
    }
  }

  const tall = kind === "background";
  const own = style === OWN_STYLE;
  // While the job runs every picture has its fixed place; afterwards only the ones that worked out are left.
  const tiles = busy
    ? Array.from({ length: VARIANTS }, (_, slot) => images.find((name) => imageSlot(name) === slot) ?? null)
    : images;

  return (
    <Sheet open={open} onClose={() => (!saving ? onClose() : undefined)}>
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
        <label htmlFor="imggen-subject">{own ? "Beschreibe dein Bild" : subjectLabel}</label>
        {own ? (
          <textarea
            id="imggen-subject"
            className="textarea"
            rows={4}
            value={subject}
            maxLength={maxSubject(style)}
            disabled={busy}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Nur dieser Text zählt, z. B. Roboter mit Kochmütze, Comic, gelber Hintergrund"
          />
        ) : (
          <input
            id="imggen-subject"
            className="input"
            value={subject}
            maxLength={maxSubject(style)}
            disabled={busy}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={tall ? "z. B. Regen über Neon-Stadt" : "z. B. Haarfarbe, Look, Stimmung"}
          />
        )}
      </div>

      {busy ? (
        <ImageGenProgress since={since} ready={images.length} offline={offline} />
      ) : (
        <button type="button" className="btn primary full" disabled={saving || !style || (own && !subject.trim())} onClick={generate}>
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
                <GeneratedImage name={name} />
              </button>
            ) : (
              <div key={`slot-${slot}`} className="imggen-tile" aria-hidden="true" />
            )
          )}
        </div>
      )}
      {tiles.length > 0 && (
        <p className="settings-hint imggen-hint">
          {images.length > 0
            ? "Tippe auf ein Bild, um es zu übernehmen."
            : notify && !discreet && isPushActiveHere()
              ? "Du kannst das Fenster schließen oder das Handy sperren. Sobald alle Bilder fertig sind, bekommst du eine Mitteilung."
              : "Jedes Bild erscheint, sobald es fertig ist. Du kannst das Fenster solange schließen oder das Handy sperren."}
        </p>
      )}
    </Sheet>
  );
};
