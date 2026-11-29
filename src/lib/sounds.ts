/**
 * Soft, short interface sounds made with WebAudio (no audio files). They stay quiet on purpose,
 * only play while the app is open and visible, and follow the iPhone ring/silent switch.
 */
const KEY = "hermes-pocket.sound";

export interface SoundPrefs {
  enabled: boolean;
  volume: "soft" | "normal";
}

const DEFAULT_PREFS: SoundPrefs = { enabled: true, volume: "soft" };
const GAIN: Record<SoundPrefs["volume"], number> = { soft: 0.045, normal: 0.085 };

export function loadSoundPrefs(): SoundPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<SoundPrefs>;
    return {
      enabled: parsed.enabled !== false,
      volume: parsed.volume === "normal" ? "normal" : "soft",
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveSoundPrefs(prefs: SoundPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

let ctx: AudioContext | null = null;
let lastReceiveAt = 0;

function getContext(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor =
    typeof window !== "undefined"
      ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
  } catch {
    ctx = null;
  }
  return ctx;
}

/** iOS only allows audio after a tap: unlock it on the first touch/click. */
export function installSoundUnlock(): void {
  if (typeof window === "undefined") return;
  const unlock = () => {
    const c = getContext();
    if (c && c.state === "suspended") void c.resume().catch(() => undefined);
    window.removeEventListener("touchend", unlock);
    window.removeEventListener("click", unlock);
  };
  window.addEventListener("touchend", unlock, { passive: true });
  window.addEventListener("click", unlock);
}

interface Note {
  freq: number;
  start: number;
  length: number;
  gain?: number;
}

function playNotes(notes: Note[], volume: SoundPrefs["volume"]): void {
  const c = getContext();
  if (!c || c.state !== "running") return;
  const base = GAIN[volume];
  const now = c.currentTime;
  for (const n of notes) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sine";
    osc.frequency.value = n.freq;
    const peak = base * (n.gain ?? 1);
    const t0 = now + n.start;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + n.length);
    osc.connect(gain).connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + n.length + 0.02);
  }
}

function allowed(): SoundPrefs | null {
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return null;
  const prefs = loadSoundPrefs();
  return prefs.enabled ? prefs : null;
}

/** A bot answered: two gentle rising notes. */
export function playReceiveSound(force = false): void {
  const prefs = force ? loadSoundPrefs() : allowed();
  if (!prefs) return;
  const nowMs = Date.now();
  if (!force && nowMs - lastReceiveAt < 1500) return;
  lastReceiveAt = nowMs;
  playNotes(
    [
      { freq: 659.25, start: 0, length: 0.16 },
      { freq: 987.77, start: 0.09, length: 0.24, gain: 0.8 },
    ],
    prefs.volume
  );
}

/** Message sent: one short, very quiet tick. */
export function playSendSound(): void {
  const prefs = allowed();
  if (!prefs) return;
  playNotes([{ freq: 523.25, start: 0, length: 0.09, gain: 0.5 }], prefs.volume);
}
