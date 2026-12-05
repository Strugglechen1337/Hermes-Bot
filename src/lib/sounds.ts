/**
 * Soft, short interface sounds made in code (no audio files). They only play while the app is
 * open and visible. On iPhone the Web Audio engine starts "suspended" and may be put to sleep
 * again, so every sound first wakes it up; if that does not work, the same notes are rendered
 * into a small WAV and played through a normal audio element.
 */
const KEY = "hermes-pocket.sound";

export interface SoundPrefs {
  enabled: boolean;
  volume: "soft" | "normal";
}

const DEFAULT_PREFS: SoundPrefs = { enabled: true, volume: "soft" };
// Peak level of one note (0..1). "soft" is clearly audible but not pushy.
const GAIN: Record<SoundPrefs["volume"], number> = { soft: 0.16, normal: 0.34 };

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
let suspendTimer: number | null = null;
let playbackSessionLocks = 0;

/**
 * Tell iOS Safari 17+ to mix short UI sounds with background media (CarPlay, Spotify, Podcasts)
 * instead of stealing the exclusive playback audio session and pausing music.
 * Never downgrades while an active TTS/audio/video playback lock is held.
 */
export function setAmbientAudioSession(force = false): void {
  if (!force && playbackSessionLocks > 0) return;
  try {
    const nav = typeof navigator !== "undefined" ? (navigator as unknown as { audioSession?: { type?: string } }) : null;
    if (nav?.audioSession && nav.audioSession.type !== "ambient") {
      nav.audioSession.type = "ambient";
    }
  } catch {
    // unsupported browser
  }
}

/**
 * Temporarily switch iOS Safari 17+ audioSession to "playback" when the user explicitly
 * taps Play on an audio/MP3/video file or TTS so playback is audible even if the Silent Switch is on.
 */
export function setPlaybackAudioSession(): void {
  try {
    const nav = typeof navigator !== "undefined" ? (navigator as unknown as { audioSession?: { type?: string } }) : null;
    if (nav?.audioSession && nav.audioSession.type !== "playback") {
      nav.audioSession.type = "playback";
    }
  } catch {
    // unsupported browser
  }
}

/** Ref-counted playback lock so concurrent players or UI ticks don't cancel each other's audio session. */
export function acquirePlaybackAudioSession(): () => void {
  playbackSessionLocks += 1;
  setPlaybackAudioSession();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    playbackSessionLocks = Math.max(0, playbackSessionLocks - 1);
    if (playbackSessionLocks === 0) {
      setAmbientAudioSession();
    }
  };
}

function getContext(): AudioContext | null {
  if (ctx) return ctx;
  setAmbientAudioSession();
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

/**
 * Configure ambient audio session on startup WITHOUT eagerly creating/resuming an AudioContext
 * on every tap (eager Web Audio activation pauses CarPlay / Bluetooth music on iOS).
 */
export function installSoundUnlock(): void {
  if (typeof window === "undefined") return;
  setAmbientAudioSession();
}

interface Note {
  freq: number;
  start: number;
  length: number;
  gain?: number;
}

async function runningContext(): Promise<AudioContext | null> {
  const c = getContext();
  if (!c) return null;
  if (c.state !== "running") {
    try {
      await Promise.race([c.resume(), new Promise((resolve) => window.setTimeout(resolve, 350))]);
    } catch {
      // fall through to the fallback
    }
  }
  return c.state === "running" ? c : null;
}

function scheduleNotes(c: AudioContext, notes: Note[], peakBase: number): void {
  const now = c.currentTime;
  for (const n of notes) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sine";
    osc.frequency.value = n.freq;
    const peak = peakBase * (n.gain ?? 1);
    const t0 = now + n.start;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + n.length);
    osc.connect(gain).connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + n.length + 0.02);
  }
}

/** The same notes as a 16-bit mono WAV, for browsers where Web Audio stays asleep. */
export function renderWav(notes: Note[], peakBase: number, sampleRate = 22050): Uint8Array {
  const total = Math.max(...notes.map((n) => n.start + n.length)) + 0.05;
  const frames = Math.floor(total * sampleRate);
  const samples = new Float32Array(frames);
  for (const n of notes) {
    const peak = peakBase * (n.gain ?? 1);
    const from = Math.floor(n.start * sampleRate);
    const count = Math.floor(n.length * sampleRate);
    const attack = Math.floor(0.012 * sampleRate);
    for (let i = 0; i < count && from + i < frames; i++) {
      const env = i < attack ? i / attack : Math.pow(0.0001 / peak, (i - attack) / Math.max(1, count - attack));
      samples[from + i] += Math.sin((2 * Math.PI * n.freq * i) / sampleRate) * peak * env;
    }
  }
  const bytes = new Uint8Array(44 + frames * 2);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + frames * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++) {
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  }
  return bytes;
}

function playWithAudioElement(notes: Note[], peakBase: number): void {
  try {
    const url = URL.createObjectURL(new Blob([renderWav(notes, peakBase) as BlobPart], { type: "audio/wav" }));
    const audio = new Audio(url);
    audio.volume = 1;
    void audio.play().catch(() => undefined);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  } catch {
    // no audio possible
  }
}

async function playNotes(notes: Note[], volume: SoundPrefs["volume"]): Promise<void> {
  setAmbientAudioSession();
  const peak = GAIN[volume];
  const c = await runningContext();
  if (c) {
    scheduleNotes(c, notes, peak);
    if (suspendTimer !== null) window.clearTimeout(suspendTimer);
    suspendTimer = window.setTimeout(() => {
      suspendTimer = null;
      if (ctx && typeof ctx.suspend === "function" && ctx.state === "running") {
        void ctx.suspend().catch(() => undefined);
      }
    }, 700);
  } else {
    playWithAudioElement(notes, peak);
  }
}

function allowed(): SoundPrefs | null {
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return null;
  const prefs = loadSoundPrefs();
  return prefs.enabled ? prefs : null;
}

/** A bot answered: two gentle rising notes. `force` is used by the "Anhören" button. */
export async function playReceiveSound(force = false): Promise<void> {
  const prefs = force ? loadSoundPrefs() : allowed();
  if (!prefs) return;
  const nowMs = Date.now();
  if (!force && nowMs - lastReceiveAt < 1500) return;
  lastReceiveAt = nowMs;
  await playNotes(
    [
      { freq: 659.25, start: 0, length: 0.2 },
      { freq: 987.77, start: 0.11, length: 0.3, gain: 0.85 },
    ],
    prefs.volume
  );
}

/** Message sent: one short, very quiet tick. */
export async function playSendSound(): Promise<void> {
  const prefs = allowed();
  if (!prefs) return;
  await playNotes([{ freq: 523.25, start: 0, length: 0.1, gain: 0.45 }], prefs.volume);
}
