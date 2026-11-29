import type { ImageKind } from "../../shared/imageStyles";

export async function startImageJob(kind: ImageKind, style: string, subject: string, count = 3): Promise<string> {
  const res = await fetch("/api/pocket/imagegen", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, style, subject, count }),
  });
  const data = (await res.json().catch(() => ({}))) as { jobId?: string; detail?: string };
  if (!res.ok || !data.jobId) throw new Error(data.detail || "Bild-Erzeugung konnte nicht gestartet werden.");
  return data.jobId;
}

export interface ImageJobState {
  status: "running" | "done" | "error";
  images: string[];
  error?: string;
}

export async function fetchImageJob(jobId: string): Promise<ImageJobState> {
  const res = await fetch(`/api/pocket/imagegen?job=${encodeURIComponent(jobId)}`, { credentials: "same-origin" });
  if (!res.ok) throw new Error("Auftrag nicht gefunden.");
  return (await res.json()) as ImageJobState;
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
