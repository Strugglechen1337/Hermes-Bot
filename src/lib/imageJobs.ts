import { fetchImageJob, ImageJobRefused } from "./imageGen";

/** A request for pictures: the server works on it even while the phone is locked. */
export interface ImageJob {
  id: string;
  style: string;
  /** Missing when another device asked for them. */
  subject?: string;
  startedAt: number;
  /** The finished pictures; missing while they are still being made. */
  images?: string[];
}

const STORAGE_KEY = "hermes-pocket.imageJobs";
/** The server keeps pictures this long. */
const KEEP_MS = 24 * 3600_000;

const ASK_EVERY_MS = 2_500;
/** A request cut off by the lock screen can hang for minutes instead of failing. */
const ANSWER_WITHIN_MS = 12_000;
/** The server gives up on a picture well before this. */
const TOO_LONG_MS = 240_000;

function readJobs(): Record<string, ImageJob> {
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") as Record<string, ImageJob>;
    return Object.fromEntries(
      Object.entries(all).filter(([, job]) => typeof job?.id === "string" && Date.now() - job.startedAt < KEEP_MS)
    );
  } catch {
    return {};
  }
}

/** The last pictures asked for by this owner (a bot, a group, the chat background) that were not used yet. */
export function loadImageJob(owner: string): ImageJob | null {
  return readJobs()[owner] ?? null;
}

export function saveImageJob(owner: string, job: ImageJob | null): void {
  const jobs = readJobs();
  if (job) jobs[owner] = job;
  else delete jobs[owner];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(jobs));
  } catch {
    // Storage full or blocked: the job is only known while the window is open.
  }
}

/** Window event: `detail` is the owner whose remembered job was replaced from outside the picture window. */
export const IMAGE_JOB_REPLACED = "hp:image-job-replaced";

/** A tapped notification brings its pictures along, also to a device that did not ask for them. */
export function adoptImageJob(owner: string, id: string, style: string): void {
  if (loadImageJob(owner)?.id === id) return;
  saveImageJob(owner, { id, style, startedAt: Date.now() });
  window.dispatchEvent(new CustomEvent(IMAGE_JOB_REPLACED, { detail: owner }));
}

/** Signing out leaves nothing of this on the device. */
export function clearImageJobs(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: nothing was saved either.
  }
}

export function newImageJob(style: string, subject: string): ImageJob {
  const bytes = [...crypto.getRandomValues(new Uint8Array(8))];
  return { id: bytes.map((b) => b.toString(16).padStart(2, "0")).join(""), style, subject, startedAt: Date.now() };
}

export interface ImageJobNews {
  images: string[];
  running: boolean;
  /** A notification will tell when they are done, in case nobody is looking by then. */
  notify?: boolean;
  /** No connection right now; it goes on by itself. */
  offline?: boolean;
  error?: string;
  /** Nothing more will come of this job. */
  over?: boolean;
}

/**
 * Follows a job until its pictures are done. Locking the phone cuts every connection, so a failed request only
 * means "ask again", and coming back asks at once. `send` hands a new job over first; repeating it is harmless
 * because the server knows the job by its id. Returns a function that stops following.
 */
export function followImageJob(
  job: ImageJob,
  tell: (news: ImageJobNews) => void,
  send?: (signal: AbortSignal) => Promise<void>
): () => void {
  let stopped = false;
  let timer = 0;
  let current: AbortController | null = null;
  let failures = 0;
  let images: string[] = [];

  const stop = () => {
    stopped = true;
    window.clearTimeout(timer);
    current?.abort();
    document.removeEventListener("visibilitychange", askIfVisible);
    window.removeEventListener("pageshow", askIfVisible);
    window.removeEventListener("online", askIfVisible);
  };
  const end = (news: Omit<ImageJobNews, "running">) => {
    stop();
    tell({ ...news, running: false });
  };

  const ask = async () => {
    window.clearTimeout(timer);
    current?.abort();
    const request = new AbortController();
    current = request;
    const outdated = () => stopped || current !== request;
    const limit = window.setTimeout(() => request.abort(), ANSWER_WITHIN_MS);
    try {
      if (send) {
        await send(request.signal);
        send = undefined;
      }
      const state = await fetchImageJob(job.id, request.signal);
      if (outdated()) return;
      failures = 0;
      if (!state) return end({ images: [], over: true, error: "Diese Bilder sind nicht mehr da. Bitte noch einmal erzeugen." });
      images = state.images;
      if (state.status === "done") return end({ images });
      if (state.status === "error") return end({ images, over: true, error: state.error || "Es wurde kein Bild erzeugt." });
      if (Date.now() - job.startedAt > TOO_LONG_MS) {
        return end({ images, error: "Das dauert zu lange. Bitte später noch einmal versuchen." });
      }
      tell({ images, running: true, notify: state.notify });
    } catch (err) {
      if (outdated()) return;
      if (err instanceof ImageJobRefused) return end({ images, over: true, error: err.message });
      failures += 1;
      if (failures > 1) tell({ images, running: true, offline: true });
    } finally {
      window.clearTimeout(limit);
    }
    timer = window.setTimeout(askIfVisible, ASK_EVERY_MS);
  };
  // A hidden app does not ask, but does at once when it is visible again. The server relies on that: to whoever does
  // not come for the finished pictures it sends a notification.
  function askIfVisible() {
    if (document.visibilityState !== "hidden") void ask();
  }

  document.addEventListener("visibilitychange", askIfVisible);
  window.addEventListener("pageshow", askIfVisible);
  window.addEventListener("online", askIfVisible);
  void ask();
  return stop;
}
