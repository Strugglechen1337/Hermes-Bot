import { useEffect, useState } from "react";

/** Group pictures live in the app's own server data (`/api/pocket/group-avatars`), one JPEG per room. */

type Versions = Record<string, number>;
let cache: Versions = {};
const listeners = new Set<(v: Versions) => void>();

function publish(next: Versions) {
  cache = next;
  listeners.forEach((l) => l(cache));
}

export function groupAvatarUrl(roomId: string, version: number): string {
  return `/api/pocket/group-avatars?id=${encodeURIComponent(roomId)}&v=${version}`;
}

export async function refreshGroupAvatars(roomIds: string[]): Promise<void> {
  if (roomIds.length === 0) return;
  try {
    const res = await fetch(`/api/pocket/group-avatars?ids=${encodeURIComponent(roomIds.join(","))}`, {
      credentials: "same-origin",
    });
    if (!res.ok) return;
    const data = (await res.json()) as { versions?: Versions };
    const next: Versions = { ...cache };
    for (const id of roomIds) delete next[id];
    publish({ ...next, ...(data.versions || {}) });
  } catch {
    // keep what we have
  }
}

export async function saveGroupAvatar(roomId: string, jpeg: Blob): Promise<void> {
  const res = await fetch(`/api/pocket/group-avatars?id=${encodeURIComponent(roomId)}`, {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": "image/jpeg" },
    body: jpeg,
  });
  if (!res.ok) throw new Error("Gruppenbild konnte nicht gespeichert werden.");
  publish({ ...cache, [roomId]: Date.now() });
}

export async function clearGroupAvatar(roomId: string): Promise<void> {
  const res = await fetch(`/api/pocket/group-avatars?id=${encodeURIComponent(roomId)}`, {
    method: "DELETE",
    credentials: "same-origin",
  });
  if (!res.ok) throw new Error("Gruppenbild konnte nicht entfernt werden.");
  const next = { ...cache };
  delete next[roomId];
  publish(next);
}

/** Picture versions for the given rooms (loads them once whenever the list of ids changes). */
export function useGroupAvatars(roomIds: string[]): Versions {
  const [versions, setVersions] = useState<Versions>(cache);
  const key = roomIds.join(",");
  useEffect(() => {
    listeners.add(setVersions);
    return () => {
      listeners.delete(setVersions);
    };
  }, []);
  useEffect(() => {
    void refreshGroupAvatars(key ? key.split(",") : []);
  }, [key]);
  return versions;
}

/** Center-crops any chosen image to a 320x320 JPEG blob. */
export async function prepareGroupAvatarBlob(file: File, size = 320): Promise<Blob> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Bild konnte nicht gelesen werden."));
      el.src = objectUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas nicht verfügbar.");
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const min = Math.min(w, h);
    ctx.drawImage(img, (w - min) / 2, (h - min) / 2, min, min, 0, 0, size, size);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (!blob) throw new Error("Bildformat konnte nicht konvertiert werden.");
    return blob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
