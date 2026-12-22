import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";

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
  setWantedImage(text("image") ?? null);
  return { bot: text("bot"), session: text("session"), room: text("room"), image: text("image") };
}

let image: string | null = null;
const imageWatchers = new Set<() => void>();
const watchImage = (tell: () => void) => {
  imageWatchers.add(tell);
  return () => void imageWatchers.delete(tell);
};

/**
 * Whose picture window is to open by itself, after a restart or because its notification was tapped. The view it
 * belongs to does that as soon as it is on screen. Null: the window is open, or something else was opened instead.
 */
export function setWantedImage(owner: string | null): void {
  image = owner;
  for (const tell of imageWatchers) tell();
}
export const isWantedImage = (owner: string): boolean => image === owner;
export const useWantedImage = (): string | null => useSyncExternalStore(watchImage, () => image);

/** Open or closed, for the view a picture window belongs to. It also opens when it is wanted. */
export function usePictureWindow(owner: string): [boolean, (open: boolean) => void] {
  const wanted = useWantedImage() === owner;
  const [open, setOpen] = useState(wanted);
  useEffect(() => {
    if (!wanted || !isWantedImage(owner)) return;
    setOpen(true);
    setWantedImage(null);
  }, [wanted, owner]);
  return [open, setOpen];
}
