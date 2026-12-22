import type { ImageKind } from "../../shared/imageStyles";

/** The server got the request and said no; any other failure only means that it has to be sent again. */
export class ImageJobRefused extends Error {}

export interface ImageOrder {
  /** Chosen by the app, so repeating the request never starts a second job. */
  id: string;
  kind: ImageKind;
  style: string;
  subject: string;
  count: number;
  /** With these two a notification follows when nobody is looking: whose pictures, and what it is called there. */
  owner?: string;
  name?: string;
}

/** Asks for pictures. */
export async function startImageJob(
  order: ImageOrder,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch("/api/pocket/imagegen", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(order),
    signal,
  });
  if (res.ok) return;
  const data = (await res.json().catch(() => ({}))) as { detail?: string };
  const message = data.detail || "Bild-Erzeugung konnte nicht gestartet werden.";
  throw res.status < 500 ? new ImageJobRefused(message) : new Error(message);
}

/** Which of the variants a picture is (names end in "-0", "-1", …). */
export const imageSlot = (name: string): number => Number(/-(\d)$/.exec(name)?.[1] ?? -1);

/** Three pictures usually take about this long. */
const TYPICAL_MS = 40_000;

/**
 * 0…1 for the progress bar. Hermes does not say how far a picture is, so time moves the bar, ever more slowly
 * and never to the end; every finished picture takes it a real step further.
 */
export function imageProgress(elapsedMs: number, ready: number, total: number): number {
  const byTime = 0.92 * (1 - Math.exp((-1.9 * Math.max(0, elapsedMs)) / TYPICAL_MS));
  return byTime + (0.97 - byTime) * Math.min(1, ready / total);
}

export interface ImageJobState {
  status: "running" | "done" | "error";
  /** Grows while the job is running. */
  images: string[];
  error?: string;
  notify?: boolean;
}

/** null: the server does not know this job (any more). */
export async function fetchImageJob(jobId: string, signal?: AbortSignal): Promise<ImageJobState | null> {
  const res = await fetch(`/api/pocket/imagegen?job=${encodeURIComponent(jobId)}`, { credentials: "same-origin", signal });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Der Auftrag lässt sich gerade nicht abfragen.");
  return (await res.json()) as ImageJobState;
}

/** A picture was taken while others were still being made: no notification about the rest. */
export async function muteImageJob(jobId: string): Promise<void> {
  await fetch(`/api/pocket/imagegen?job=${encodeURIComponent(jobId)}`, { method: "DELETE", credentials: "same-origin" }).catch(() => undefined);
}

export function generatedImageUrl(name: string): string {
  return `/api/pocket/imagegen?file=${encodeURIComponent(name)}`;
}

/** Center-crops to `w`x`h` and returns a JPEG blob (used for avatars and for phone backgrounds). */
export async function cropToJpeg(src: Blob, w: number, h: number, quality = 0.82): Promise<Blob> {
  const url = URL.createObjectURL(src);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Bild konnte nicht gelesen werden."));
      el.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas nicht verfügbar.");
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const scale = Math.max(w / iw, h / ih);
    const sw = w / scale;
    const sh = h / scale;
    ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) throw new Error("Bildformat konnte nicht konvertiert werden.");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
