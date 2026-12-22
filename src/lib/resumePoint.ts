import { useLayoutEffect } from "react";

/**
 * Where to go on after a restart. A phone often throws the app out of memory while it is locked; it then starts
 * from scratch and whatever was being made seems to be gone. So a view with work in progress names itself here,
 * and what is named at the moment the app is hidden is opened again on the next start.
 */
export interface ResumePoint {
  bot?: string;
  /** Only when it is not the bot's main chat. */
  session?: string;
  room?: string;
  /** Owner of an open picture window: "avatar:<bot>", "group:<room>" or "background". */
  image?: string;
}

const STORAGE_KEY = "hermes-pocket.resume";
/** Whoever comes back later than this starts on the usual page. */
const FRESH_MS = 60 * 60_000;

const active = new Set<ResumePoint>();
let image: string | null = null;

/** Names what is being worked on in this view; null when nothing is. Never use it for private bots. */
export function useResumePoint(point: ResumePoint | null): void {
  const key = point ? JSON.stringify(point) : "";
  // Together with what is on screen, not some time after it: the phone can be locked in between.
  useLayoutEffect(() => {
    if (!key) return;
    const entry = JSON.parse(key) as ResumePoint;
    active.add(entry);
    return () => void active.delete(entry);
  }, [key]);
}

function forget(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: there is nothing to forget either.
  }
}

function note(): void {
  if (active.size === 0) return forget();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...Object.assign({}, ...active), at: Date.now() }));
  } catch {
    // Storage full or blocked: the next start is an ordinary one.
  }
}

/** Call once at the start. Returns a function that stops it. */
export function watchResumePoint(): () => void {
  const onChange = () => (document.visibilityState === "hidden" ? note() : forget());
  document.addEventListener("visibilitychange", onChange);
  window.addEventListener("pagehide", note);
  return () => {
    document.removeEventListener("visibilitychange", onChange);
    window.removeEventListener("pagehide", note);
  };
}

/** What was going on when the app was last hidden. Asking for it forgets it. */
export function takeResumePoint(): ResumePoint | null {
  let saved: Record<string, unknown> = {};
  try {
    saved = (JSON.parse(localStorage.getItem(STORAGE_KEY) || "null") as Record<string, unknown> | null) ?? {};
  } catch {
    // unreadable: treated like nothing
  }
  forget();
  if (typeof saved.at !== "number" || Date.now() - saved.at > FRESH_MS) return null;
  const text = (key: keyof ResumePoint) => (typeof saved[key] === "string" ? (saved[key] as string) : undefined);
  image = text("image") ?? null;
  return { bot: text("bot"), session: text("session"), room: text("room"), image: text("image") };
}

/** True until the picture window of this owner is open again. */
export const isResumedImage = (owner: string): boolean => image === owner;

/** The window is open again, or something else was opened instead. */
export function clearResumedImage(): void {
  image = null;
}
