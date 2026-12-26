/**
 * Read-aloud for bot replies. When the server has Piper voices installed, every bot speaks with its own voice
 * (rendered on the server, played here as MP3 piece by piece so long answers start quickly). Otherwise, or when
 * the server fails, the device's built-in German voice reads instead.
 */

import { acquirePlaybackAudioSession } from "./sounds";

let currentlySpeakingKey: string | null = null;
const listeners = new Set<(activeKey: string | null) => void>();
/** Bumped on every start/stop so an older run notices it was replaced. */
let generation = 0;
let audioEl: HTMLAudioElement | null = null;
let currentObjectUrl: string | null = null;
let pendingAudioCancel: (() => void) | null = null;
let releaseSessionLock: (() => void) | null = null;

function ensurePlaybackSession(): void {
  if (!releaseSessionLock) {
    releaseSessionLock = acquirePlaybackAudioSession();
  }
}

function clearPlaybackSession(): void {
  if (releaseSessionLock) {
    const fn = releaseSessionLock;
    releaseSessionLock = null;
    fn();
  }
}

function notify(key: string | null): void {
  currentlySpeakingKey = key;
  for (const fn of listeners) {
    fn(key);
  }
}

function hasSpeechSynthesis(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}

export function isTtsSupported(): boolean {
  return hasSpeechSynthesis() || (typeof window !== "undefined" && typeof Audio !== "undefined");
}

export function subscribeTtsState(cb: (activeKey: string | null) => void): () => void {
  listeners.add(cb);
  cb(currentlySpeakingKey);
  return () => {
    listeners.delete(cb);
  };
}

function releaseAudio(): void {
  if (pendingAudioCancel) {
    const cancel = pendingAudioCancel;
    pendingAudioCancel = null;
    cancel();
  }
  if (audioEl) {
    audioEl.onended = null;
    audioEl.onerror = null;
    try {
      audioEl.pause();
    } catch {
      // ignore
    }
  }
  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = null;
  }
}

export function stopSpeaking(): void {
  generation++;
  releaseAudio();
  clearPlaybackSession();
  if (hasSpeechSynthesis()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  notify(null);
}

export function cleanTextForSpeech(raw: string): string {
  return (raw || "")
    .replace(
      /\[(?:POCKET_PAGE|PACKAGE_CARD|DEAL_CARD|SECRET_REQUEST|SECRET_FORM|VAULT_REQUEST|CHECKLIST|REACT|SUMMARY|BROWSER_HELP|VERIFY_REQUEST|CHOICE_CARD):(?:\[[^\][]*\]|[^\][])*\]/gi,
      " "
    )
    .replace(/`?MEDIA:\s*\/[^\s`<>()[\]"']+`?/gi, " ")
    .replace(/```[\s\S]*?```/g, " Codeblock ")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/[^\s]+/g, "")
    .replace(/[*_~`#>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Splits text at sentence ends: a short first piece (starts fast), then larger ones. */
export function splitSpeechChunks(text: string, firstMax = 220, restMax = 700): string[] {
  const sentences = text.match(/[^.!?…]+[.!?…]+["»“)]*\s*|[^.!?…]+$/g) ?? [text];
  const out: string[] = [];
  let cur = "";
  const limit = () => (out.length === 0 ? firstMax : restMax);
  for (let s of sentences) {
    while (s.length > limit()) {
      if (cur.trim()) {
        out.push(cur.trim());
        cur = "";
      }
      const max = limit();
      const space = s.lastIndexOf(" ", max);
      const cut = space > max / 2 ? space : max;
      out.push(s.slice(0, cut).trim());
      s = s.slice(cut);
    }
    if (cur && (cur + s).length > limit()) {
      out.push(cur.trim());
      cur = "";
    }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

// ---- server voices ------------------------------------------------------------------------------------------

export interface ServerVoices {
  available: boolean;
  voices: { id: string; label: string; engine?: "piper" | "openai" }[];
  assignments: Record<string, string>;
  /** The local voice each bot reads with when the ChatGPT voice fails. */
  fallback: Record<string, string>;
  /** A key for the ChatGPT voices is stored on the server (the key itself never comes back). */
  openaiConfigured: boolean;
}

let voicesCache: ServerVoices | null = null;
let voicesLoading: Promise<ServerVoices | null> | null = null;
const voiceListeners = new Set<(v: ServerVoices | null) => void>();

function publishVoices(v: ServerVoices | null): void {
  voicesCache = v;
  for (const fn of voiceListeners) fn(v);
}

function parseVoices(data: unknown): ServerVoices | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Partial<ServerVoices> & { openai?: { configured?: boolean } };
  return {
    available: Boolean(d.available),
    voices: Array.isArray(d.voices) ? d.voices : [],
    assignments: d.assignments && typeof d.assignments === "object" ? d.assignments : {},
    fallback: d.fallback && typeof d.fallback === "object" ? d.fallback : {},
    openaiConfigured: Boolean(d.openai?.configured),
  };
}

/** Stores (key) or removes (null) the OpenAI key for the ChatGPT voices on the server. */
export async function setOpenAiVoiceKey(key: string | null): Promise<void> {
  const res = await fetch("/api/pocket/tts/openai-key", {
    method: key ? "PUT" : "DELETE",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    ...(key ? { body: JSON.stringify({ key }) } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as { detail?: string };
  if (!res.ok) throw new Error(data.detail || "Schlüssel konnte nicht gespeichert werden.");
  publishVoices(parseVoices(data));
}

export function loadServerVoices(force = false): Promise<ServerVoices | null> {
  if (voicesCache && !force) return Promise.resolve(voicesCache);
  if (voicesLoading && !force) return voicesLoading;
  voicesLoading = fetch("/api/pocket/tts/voices", { credentials: "same-origin" })
    .then(async (res) => (res.ok ? parseVoices(await res.json()) : null))
    .catch(() => null)
    .then((v) => {
      publishVoices(v);
      voicesLoading = null;
      return v;
    });
  return voicesLoading;
}

export function subscribeServerVoices(cb: (v: ServerVoices | null) => void): () => void {
  voiceListeners.add(cb);
  cb(voicesCache);
  if (!voicesCache) void loadServerVoices();
  return () => {
    voiceListeners.delete(cb);
  };
}

export async function setBotVoice(bot: string, voice: string): Promise<void> {
  const res = await fetch("/api/pocket/tts/voices", {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bot, voice }),
  });
  const data = (await res.json().catch(() => ({}))) as { detail?: string };
  if (!res.ok) throw new Error(data.detail || "Stimme konnte nicht gespeichert werden.");
  publishVoices(parseVoices(data));
}

// a short silent WAV: played inside the tap so iOS lets the same element play the real audio afterwards
const SILENT_WAV =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";

function unlockAudio(): HTMLAudioElement {
  if (!audioEl) audioEl = new Audio();
  audioEl.src = SILENT_WAV;
  void audioEl.play().catch(() => undefined);
  return audioEl;
}

/** Call inside a tap when a reply should be read aloud later (iOS only lets an element play after a tap). */
export function primeAudio(): void {
  if (typeof Audio === "undefined") return;
  if (currentlySpeakingKey) return;
  unlockAudio();
}

/** Reads a finished reply aloud without a tap (works once primeAudio ran in an earlier tap). */
export function speakReply(key: string, rawText: string, bot: string): void {
  if (currentlySpeakingKey === key) return;
  toggleSpeakText(key, rawText, { bot, skipUnlock: true });
}

async function fetchChunk(text: string, target: { bot?: string; voice?: string }): Promise<Blob> {
  const res = await fetch("/api/pocket/tts", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, ...target }),
  });
  if (!res.ok) throw new Error("tts_failed");
  return res.blob();
}

function playBlob(el: HTMLAudioElement, blob: Blob, gen: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (gen !== generation) return resolve();
    if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = URL.createObjectURL(blob);
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      if (pendingAudioCancel === cancel) pendingAudioCancel = null;
      el.onended = null;
      el.onerror = null;
      if (err) reject(err);
      else resolve();
    };
    const cancel = () => finish();
    pendingAudioCancel = cancel;
    el.onended = () => finish();
    el.onerror = () => finish(new Error("playback_failed"));
    el.src = currentObjectUrl;
    el.play().catch((err) => finish(err instanceof Error ? err : new Error(String(err))));
  });
}

async function speakWithServer(key: string, text: string, target: { bot?: string; voice?: string }, gen: number, el: HTMLAudioElement): Promise<void> {
  const voices = await loadServerVoices();
  if (gen !== generation) return; // stopped meanwhile
  if (!voices?.available) throw new Error("no_server_voices");
  const chunks = splitSpeechChunks(text.slice(0, 6000));
  let next: Promise<Blob> | null = chunks.length ? fetchChunk(chunks[0], target) : null;
  for (let i = 0; i < chunks.length && next; i++) {
    let blob: Blob;
    try {
      blob = await next;
    } catch (err) {
      if (i === 0) throw err;
      // Mid-message chunk failed: continue remaining text via device voice instead of restarting from word 1
      if (gen === generation) {
        releaseAudio();
        const remaining = chunks.slice(i).join(" ");
        if (remaining) speakWithDevice(key, remaining, gen);
        else {
          clearPlaybackSession();
          notify(null);
        }
      }
      return;
    }
    if (gen !== generation) return;
    next = i + 1 < chunks.length ? fetchChunk(chunks[i + 1], target) : null;
    next?.catch(() => undefined);
    await playBlob(el, blob, gen);
    if (gen !== generation) return;
  }
  if (gen === generation && currentlySpeakingKey === key) {
    releaseAudio();
    clearPlaybackSession();
    notify(null);
  }
}

function speakWithDevice(key: string, spoken: string, gen: number): boolean {
  if (!hasSpeechSynthesis() || gen !== generation) {
    if (gen === generation) {
      clearPlaybackSession();
      notify(null);
    }
    return false;
  }
  ensurePlaybackSession();
  const utterance = new SpeechSynthesisUtterance(spoken.slice(0, 3000));
  utterance.lang = "de-DE";
  utterance.rate = 1.03;
  try {
    const voices = window.speechSynthesis.getVoices();
    const deVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith("de") && v.localService) ||
      voices.find((v) => v.lang.toLowerCase().startsWith("de"));
    if (deVoice) utterance.voice = deVoice;
  } catch {
    // use browser default voice
  }
  utterance.onend = () => {
    if (gen === generation && currentlySpeakingKey === key) {
      clearPlaybackSession();
      notify(null);
    }
  };
  utterance.onerror = () => {
    if (gen === generation && currentlySpeakingKey === key) {
      clearPlaybackSession();
      notify(null);
    }
  };
  notify(key);
  try {
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    clearPlaybackSession();
    notify(null);
    return false;
  }
}

/**
 * Starts reading (or stops when this key is already playing). Pass `bot` so the bot's own voice is used, or
 * `voice` for a preview of one voice. Must be called from a tap.
 */
export function toggleSpeakText(
  key: string,
  rawText: string,
  target: { bot?: string; voice?: string; skipUnlock?: boolean } = {}
): boolean {
  if (!isTtsSupported()) return false;
  if (currentlySpeakingKey === key) {
    stopSpeaking();
    return false;
  }
  stopSpeaking();
  const spoken = cleanTextForSpeech(rawText);
  if (!spoken) return false;
  const gen = generation;
  ensurePlaybackSession();
  if (typeof Audio === "undefined" || (!target.bot && !target.voice)) return speakWithDevice(key, spoken, gen);
  const el = target.skipUnlock ? (audioEl ?? (audioEl = new Audio())) : unlockAudio();
  notify(key);
  const serverTarget = { ...(target.bot ? { bot: target.bot } : {}), ...(target.voice ? { voice: target.voice } : {}) };
  void speakWithServer(key, spoken, serverTarget, gen, el).catch(() => {
    if (gen !== generation) return;
    releaseAudio();
    speakWithDevice(key, spoken, gen);
  });
  return true;
}
