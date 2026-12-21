import { hermesWs } from "./hermesWs";

/**
 * Loads a profile's native Hermes avatar via `profiles.get_asset`.
 * Returns a data URL (data:image/...) or null if none is set.
 */
export async function fetchBotAvatar(profileName: string): Promise<string | null> {
  try {
    const res = await hermesWs.call<{ found?: boolean; data?: string | null }>(
      "profiles.get_asset",
      { name: profileName, asset: "avatar" },
      10_000
    );
    if (res?.found && typeof res.data === "string" && res.data.startsWith("data:image/")) {
      return res.data;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Stores a square avatar data URL natively in Hermes (`~/.hermes/profiles/<name>/assets/avatar.*`).
 */
export async function saveBotAvatar(profileName: string, dataUrl: string): Promise<void> {
  await hermesWs.call(
    "profiles.set_asset",
    { name: profileName, asset: "avatar", data: dataUrl },
    15_000
  );
}

/**
 * Removes a profile's custom avatar in Hermes.
 */
export async function clearBotAvatar(profileName: string): Promise<void> {
  await hermesWs.call(
    "profiles.set_asset",
    { name: profileName, asset: "avatar", clear: true },
    10_000
  );
}

/**
 * Center-crops and compresses any chosen image (including large iPhone photos)
 * into a crisp 320x320 JPEG data URL suitable for Hermes profile assets.
 */
export async function prepareAvatarDataUrl(file: File, size = 320): Promise<string> {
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
    try {
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas nicht verfügbar.");

      const minSide = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
      const sx = ((img.naturalWidth || img.width) - minSide) / 2;
      const sy = ((img.naturalHeight || img.height) - minSide) / 2;

      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
      if (!dataUrl.startsWith("data:image/jpeg;base64,")) {
        throw new Error("Bildformat konnte nicht konvertiert werden.");
      }
      return dataUrl;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const AVATAR_CACHE_KEY = "hp.avatars.v1";

/** Avatars of the last visit, so the bot list shows pictures at once instead of after the websocket round trips. */
export function loadCachedAvatars(): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(AVATAR_CACHE_KEY) || "{}") as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, string> = {};
    for (const [name, url] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof url === "string" && url.startsWith("data:image/")) out[name] = url;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveCachedAvatars(map: Record<string, string>): void {
  try {
    if (Object.keys(map).length === 0) localStorage.removeItem(AVATAR_CACHE_KEY);
    else localStorage.setItem(AVATAR_CACHE_KEY, JSON.stringify(map));
  } catch {
    // storage full or unavailable: the avatars simply load fresh next time
  }
}
