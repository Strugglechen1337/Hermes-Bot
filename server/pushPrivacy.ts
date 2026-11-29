import fs from "node:fs";
import path from "node:path";
import { getPushDataDir } from "./push.js";

/** True when the user chose to show only "Neue Nachricht" in notifications (read straight from the prefs file). */
export function isPushPreviewHidden(): boolean {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(getPushDataDir(), "ui-preferences.json"), "utf8")) as { hidePushPreview?: unknown };
    return raw.hidePushPreview === true;
  } catch {
    return false;
  }
}

/** Bot and group messages carry text; app notices (crash, login, compatibility) do not. */
export function maskPushBody(payload: { body: string; bot?: string; url?: string }, hidden: boolean): string {
  const isMessage = Boolean(payload.bot) || /[?&]room=/.test(payload.url || "");
  return hidden && isMessage ? "Neue Nachricht" : payload.body;
}
