import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import { loadDotEnv, type ServerConfig } from "./config.js";
import { getPushDataDir, verifyHermesSession } from "./push.js";
import { isSameOriginRequest } from "./security.js";

/**
 * Read-aloud with local voices: Piper (https://github.com/rhasspy/piper) runs on the server itself, so no text
 * leaves the machine and no account is needed. Expected layout (override with HERMES_POCKET_PIPER_DIR):
 *   ~/piper-tts/piper/piper                     the Piper binary
 *   ~/piper-tts/voices/<model>.onnx(.json)      voice models
 * ffmpeg turns Piper's raw audio into small MP3s and shifts the pitch for voice variants, so every bot can sound
 * different even though there are only a few female German models. Each bot gets its own voice once and keeps it.
 */

export interface VoiceDef {
  id: string;
  label: string;
  model: string;
  /** Pitch factor applied with ffmpeg (1 = unchanged). */
  pitch: number;
  /** "openai": rendered by the OpenAI speech API (the ChatGPT voices), needs a key; default Piper on this server. */
  engine?: "piper" | "openai";
  openaiVoice?: string;
}

export const VOICES: VoiceDef[] = [
  { id: "kerstin", label: "Kerstin", model: "de_DE-kerstin-medium", pitch: 1 },
  { id: "ramona", label: "Ramona", model: "de_DE-ramona-low", pitch: 1 },
  { id: "eva", label: "Eva", model: "de_DE-eva_k-x_low", pitch: 1 },
  { id: "kerstin-hell", label: "Kerstin (hell)", model: "de_DE-kerstin-medium", pitch: 1.07 },
  { id: "ramona-hell", label: "Ramona (hell)", model: "de_DE-ramona-low", pitch: 1.07 },
  { id: "eva-hell", label: "Eva (hell)", model: "de_DE-eva_k-x_low", pitch: 1.07 },
  { id: "kerstin-warm", label: "Kerstin (warm)", model: "de_DE-kerstin-medium", pitch: 0.94 },
  { id: "ramona-warm", label: "Ramona (warm)", model: "de_DE-ramona-low", pitch: 0.94 },
  { id: "eva-warm", label: "Eva (warm)", model: "de_DE-eva_k-x_low", pitch: 0.94 },
];

/** The ChatGPT voices of the OpenAI speech API. Only offered when a key is stored; never handed out automatically. */
export const OPENAI_VOICES: VoiceDef[] = ["marin", "cedar", "coral", "nova", "shimmer", "sage", "ballad", "alloy", "ash", "echo", "fable", "onyx", "verse"].map(
  (v) => ({ id: `openai-${v}`, label: `${v[0].toUpperCase()}${v.slice(1)} (ChatGPT)`, model: "", pitch: 1, engine: "openai", openaiVoice: v })
);

export const MAX_TTS_CHARS = 1500;
const MAX_CACHE_FILES = 400;
const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

function piperDir(): string {
  return process.env.HERMES_POCKET_PIPER_DIR?.trim() || path.join(os.homedir(), "piper-tts");
}

function hermesHome(): string {
  return process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
}

function modelPath(model: string, dir = piperDir()): string {
  return path.join(dir, "voices", `${model}.onnx`);
}

export function availableVoices(dir = piperDir()): VoiceDef[] {
  if (!fs.existsSync(path.join(dir, "piper", "piper"))) return [];
  return VOICES.filter((v) => fs.existsSync(modelPath(v.model, dir)) && fs.existsSync(`${modelPath(v.model, dir)}.json`));
}

// ---- OpenAI key (stored by the app, write-only) ----------------------------------------------------------------

const OPENAI_KEY_RE = /^sk-[A-Za-z0-9_-]{20,300}$/;

function openAiKeyFile(dataDir = getPushDataDir()): string {
  return path.join(dataDir, "openai-tts-key");
}

/** The key for the ChatGPT voices: OPENAI_TTS_API_KEY in the environment or the app's .env, else the one saved in the app. */
export function getOpenAiKey(dataDir?: string): string | null {
  const fromEnv = process.env.OPENAI_TTS_API_KEY?.trim() || loadDotEnv(path.resolve(process.cwd(), ".env")).OPENAI_TTS_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  try {
    const saved = fs.readFileSync(openAiKeyFile(dataDir), "utf8").trim();
    return saved || null;
  } catch {
    return null;
  }
}

export function isValidOpenAiKeyFormat(key: string): boolean {
  return OPENAI_KEY_RE.test(key);
}

export function saveOpenAiKey(key: string | null, dataDir?: string): void {
  const file = openAiKeyFile(dataDir);
  if (!key) {
    fs.rmSync(file, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, key, { mode: 0o600 });
}

/** Voices a bot can be given: the installed Piper voices, plus the ChatGPT voices when a key is there. */
export function selectableVoices(opts: { dir?: string; dataDir?: string } = {}): VoiceDef[] {
  return [...(getOpenAiKey(opts.dataDir) ? OPENAI_VOICES : []), ...availableVoices(opts.dir)];
}

async function checkOpenAiKey(key: string): Promise<string | null> {
  try {
    const res = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
    if (res.status === 401) return "OpenAI lehnt diesen Schlüssel ab.";
    if (!res.ok) return `OpenAI antwortet mit Fehler ${res.status}.`;
    return null;
  } catch {
    return "OpenAI ist gerade nicht erreichbar.";
  }
}

export const DEFAULT_OPENAI_TTS_MODEL = "gpt-realtime-2.1-mini";
const LEGACY_SPEECH_MODEL_RE = /^(tts-1(-hd)?|gpt-4o-mini-tts)/i;

export function getOpenAiTtsModel(): string {
  return process.env.HERMES_POCKET_OPENAI_TTS_MODEL?.trim() || DEFAULT_OPENAI_TTS_MODEL;
}

/** Wraps raw 16-bit mono PCM into a standard RIFF WAV container (used as fallback if ffmpeg is absent). */
export function pcmToWav(pcm: Buffer, sampleRateHz = 24_000): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRateHz, 24);
  header.writeUInt32LE(sampleRateHz * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function pcmToMp3(pcm: Buffer, sampleRateHz = 24_000): Promise<Buffer> {
  return new Promise((resolve) => {
    const ffmpeg = spawn(
      "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-f", "s16le", "-ar", String(sampleRateHz), "-ac", "1", "-i", "pipe:0", "-b:a", "64k", "-f", "mp3", "pipe:1"],
      { stdio: ["pipe", "pipe", "ignore"] }
    );
    const chunks: Buffer[] = [];
    let settled = false;
    const finish = (buf: Buffer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(buf);
    };
    const timer = setTimeout(() => {
      ffmpeg.kill("SIGKILL");
      finish(pcmToWav(pcm, sampleRateHz));
    }, 30_000);
    ffmpeg.on("error", () => finish(pcmToWav(pcm, sampleRateHz)));
    ffmpeg.stdin.on("error", () => undefined);
    ffmpeg.stdout.on("data", (c: Buffer) => chunks.push(c));
    ffmpeg.on("close", (code) => {
      const out = Buffer.concat(chunks);
      finish(code === 0 && out.length > 0 ? out : pcmToWav(pcm, sampleRateHz));
    });
    ffmpeg.stdin.end(pcm);
  });
}

export interface RealtimeTtsOptions {
  endpointUrl?: string;
  timeoutMs?: number;
  encodePcm?: (pcm: Buffer, rate: number) => Promise<Buffer>;
}

/**
 * Generates read-aloud audio via OpenAI's Realtime WebSocket API (`gpt-realtime-2.1-mini`),
 * replacing the deprecated `/v1/audio/speech` models (`tts-1`, `tts-1-hd`, `gpt-4o-mini-tts`).
 */
export async function runOpenAiRealtime(
  text: string,
  voice: VoiceDef,
  key: string,
  model = getOpenAiTtsModel(),
  opts: RealtimeTtsOptions = {}
): Promise<Buffer> {
  const url = opts.endpointUrl || `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`;
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const encodePcm = opts.encodePcm ?? pcmToMp3;

  const pcm = await new Promise<Buffer>((resolve, reject) => {
    const ws = new WebSocket(url, {
      headers: { Authorization: `Bearer ${key}` },
    });
    const audioChunks: Buffer[] = [];
    let settled = false;
    let responseSent = false;

    const cleanup = () => {
      clearTimeout(timer);
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      } catch {
        // ignore
      }
    };
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const succeed = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const body = Buffer.concat(audioChunks);
      if (body.length === 0) reject(new Error("OpenAI hat kein Audio geliefert."));
      else resolve(body);
    };

    const timer = setTimeout(() => fail(new Error("Vorlesen über OpenAI dauert zu lange.")), timeoutMs);

    const sendResponseCreate = () => {
      if (responseSent) return;
      responseSent = true;
      ws.send(
        JSON.stringify({
          type: "response.create",
          response: {
            conversation: "none",
            output_modalities: ["audio"],
            instructions:
              "Du bist eine reine Vorlesestimme. Lies den Text des Nutzers exakt und wortwörtlich auf Deutsch in ruhigem, natürlichem Tempo vor. Füge nichts hinzu, kommentiere nichts, fasse nichts zusammen und antworte nicht auf den Inhalt.",
            input: [
              {
                type: "message",
                role: "user",
                content: [{ type: "input_text", text }],
              },
            ],
          },
        })
      );
    };

    ws.on("unexpected-response", (_req, res) => {
      const code = res.statusCode || 500;
      fail(
        new Error(
          code === 401
            ? "OpenAI-Schlüssel ungültig."
            : code === 429
              ? "OpenAI-Guthaben oder Limit erreicht."
              : `OpenAI Realtime antwortet mit Fehler ${code}.`
        )
      );
    });

    ws.on("open", () => {
      ws.send(
        JSON.stringify({
          type: "session.update",
          session: {
            type: "realtime",
            output_modalities: ["audio"],
            audio: {
              output: {
                format: { type: "audio/pcm", rate: 24_000 },
                voice: voice.openaiVoice || "marin",
              },
            },
          },
        })
      );
    });

    ws.on("message", (raw) => {
      let ev: Record<string, unknown>;
      try {
        ev = JSON.parse(typeof raw === "string" ? raw : Buffer.from(raw as Buffer).toString("utf8")) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = typeof ev.type === "string" ? ev.type : "";
      if (type === "session.updated") {
        sendResponseCreate();
        return;
      }
      if ((type === "response.output_audio.delta" || type === "response.audio.delta") && typeof ev.delta === "string" && ev.delta) {
        audioChunks.push(Buffer.from(ev.delta, "base64"));
        return;
      }
      if (type === "response.done") {
        const resp = ev.response as { status?: string; status_details?: { error?: { message?: string; code?: string } } } | undefined;
        if (resp?.status === "failed") {
          const msg = resp.status_details?.error?.message || "OpenAI konnte kein Audio erzeugen.";
          fail(new Error(msg));
          return;
        }
        succeed();
        return;
      }
      if (type === "error") {
        const errObj = ev.error as { message?: string; code?: string } | undefined;
        const msg = errObj?.message || "OpenAI-Realtime-Fehler beim Vorlesen.";
        fail(new Error(msg));
      }
    });

    ws.on("error", (err) => {
      fail(new Error(err instanceof Error && err.message ? err.message : "OpenAI Realtime ist gerade nicht erreichbar."));
    });

    ws.on("close", (code) => {
      if (!settled) {
        if (audioChunks.length > 0) succeed();
        else fail(new Error(`OpenAI Realtime getrennt (Code ${code}).`));
      }
    });
  });

  return encodePcm(pcm, 24_000);
}

async function runOpenAi(text: string, voice: VoiceDef, key: string): Promise<Buffer> {
  const model = getOpenAiTtsModel();
  if (!LEGACY_SPEECH_MODEL_RE.test(model)) {
    return runOpenAiRealtime(text, voice, key, model);
  }
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      voice: voice.openaiVoice,
      input: text,
      response_format: "mp3",
      instructions: "Sprich natürliches, freundliches Deutsch in ruhigem Tempo.",
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    throw new Error(
      res.status === 401 ? "OpenAI-Schlüssel ungültig." : res.status === 429 ? "OpenAI-Guthaben oder Limit erreicht." : `OpenAI antwortet mit Fehler ${res.status}.`
    );
  }
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length === 0) throw new Error("OpenAI hat kein Audio geliefert.");
  return body;
}

function sampleRate(model: string, dir = piperDir()): number {
  try {
    const cfg = JSON.parse(fs.readFileSync(`${modelPath(model, dir)}.json`, "utf8")) as { audio?: { sample_rate?: number } };
    return cfg.audio?.sample_rate || 22050;
  } catch {
    return 22050;
  }
}

// ---- voice per bot -------------------------------------------------------------------------------------------

function assignmentsFile(dataDir = getPushDataDir()): string {
  return path.join(dataDir, "bot-voices.json");
}

export function loadAssignments(dataDir?: string): Record<string, string> {
  try {
    const parsed = JSON.parse(fs.readFileSync(assignmentsFile(dataDir), "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, string> = {};
    for (const [bot, voice] of Object.entries(parsed as Record<string, unknown>)) {
      if (SAFE_PROFILE_NAME_RE.test(bot) && typeof voice === "string" && VOICES.some((v) => v.id === voice)) out[bot] = voice;
    }
    return out;
  } catch {
    return {};
  }
}

function saveAssignments(map: Record<string, string>, dataDir?: string): void {
  const file = assignmentsFile(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(map, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function listBots(home = hermesHome()): string[] {
  const names = ["default"];
  try {
    for (const e of fs.readdirSync(path.join(home, "profiles"), { withFileTypes: true })) {
      if (e.isDirectory() && SAFE_PROFILE_NAME_RE.test(e.name)) names.push(e.name);
    }
  } catch {
    // no profiles folder
  }
  return names;
}

/**
 * Gives every bot without a voice the next one nobody uses yet (cycling when there are more bots than voices),
 * keeps existing choices and drops entries of bots that no longer exist.
 */
export function assignVoices(bots: string[], current: Record<string, string>, voices: VoiceDef[]): Record<string, string> {
  const next: Record<string, string> = {};
  for (const bot of bots) if (current[bot]) next[bot] = current[bot];
  if (voices.length === 0) return next;
  const sorted = [...bots].sort((a, b) => (a === "default" ? -1 : b === "default" ? 1 : a.localeCompare(b)));
  for (const bot of sorted) {
    if (next[bot]) continue;
    const used = new Map<string, number>();
    for (const v of Object.values(next)) used.set(v, (used.get(v) ?? 0) + 1);
    let pick = voices[0];
    for (const v of voices) if ((used.get(v.id) ?? 0) < (used.get(pick.id) ?? 0)) pick = v;
    next[bot] = pick.id;
  }
  return next;
}

export function currentAssignments(opts: { home?: string; dataDir?: string; dir?: string } = {}): Record<string, string> {
  const current = loadAssignments(opts.dataDir);
  const next = assignVoices(listBots(opts.home), current, availableVoices(opts.dir));
  if (JSON.stringify(next) !== JSON.stringify(current)) {
    try {
      saveAssignments(next, opts.dataDir);
    } catch {
      // read-only data folder: still answer with the computed mapping
    }
  }
  return next;
}

/** Bright, friendly ChatGPT voices handed out automatically (others can still be picked by hand). */
const AUTO_CHATGPT_VOICES = ["marin", "coral", "nova", "shimmer", "sage", "alloy"].map((v) => OPENAI_VOICES.find((o) => o.openaiVoice === v)!);
/** Marker in the ChatGPT map: this bot chose to keep its local voice. */
export const LOCAL_CHOICE = "local";

function chatGptFile(dataDir = getPushDataDir()): string {
  return path.join(dataDir, "bot-voices-chatgpt.json");
}

export function loadChatGptAssignments(dataDir?: string): Record<string, string> {
  try {
    const parsed = JSON.parse(fs.readFileSync(chatGptFile(dataDir), "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, string> = {};
    for (const [bot, voice] of Object.entries(parsed as Record<string, unknown>)) {
      if (SAFE_PROFILE_NAME_RE.test(bot) && typeof voice === "string" && (voice === LOCAL_CHOICE || OPENAI_VOICES.some((v) => v.id === voice))) out[bot] = voice;
    }
    return out;
  } catch {
    return {};
  }
}

function saveChatGptAssignments(map: Record<string, string>, dataDir?: string): void {
  const file = chatGptFile(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(map, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** With a key, every bot gets its own ChatGPT voice once (and keeps it); without a key nothing changes. */
export function currentChatGptAssignments(opts: { home?: string; dataDir?: string } = {}): Record<string, string> {
  if (!getOpenAiKey(opts.dataDir)) return {};
  const current = loadChatGptAssignments(opts.dataDir);
  const next = assignVoices(listBots(opts.home), current, AUTO_CHATGPT_VOICES);
  if (JSON.stringify(next) !== JSON.stringify(current)) {
    try {
      saveChatGptAssignments(next, opts.dataDir);
    } catch {
      // read-only data folder
    }
  }
  return next;
}

/**
 * The voice each bot speaks with (`voices`) and the local one it falls back to (`fallback`): the ChatGPT voice
 * when a key is stored and the bot did not choose its local voice, else the local voice.
 */
export function effectiveAssignments(opts: { home?: string; dataDir?: string; dir?: string } = {}): {
  voices: Record<string, string>;
  fallback: Record<string, string>;
} {
  const fallback = currentAssignments(opts);
  const chat = currentChatGptAssignments(opts);
  const voices: Record<string, string> = { ...fallback };
  for (const [bot, voice] of Object.entries(chat)) if (voice !== LOCAL_CHOICE) voices[bot] = voice;
  return { voices, fallback };
}

/** A hand-picked voice: a ChatGPT voice goes into the ChatGPT map, a local one becomes the fallback and, with a key, the bot's choice. */
export function chooseVoice(bot: string, voiceId: string, opts: { home?: string; dataDir?: string; dir?: string } = {}): void {
  if (OPENAI_VOICES.some((v) => v.id === voiceId)) {
    saveChatGptAssignments({ ...currentChatGptAssignments(opts), [bot]: voiceId }, opts.dataDir);
    return;
  }
  saveAssignments({ ...currentAssignments(opts), [bot]: voiceId }, opts.dataDir);
  if (getOpenAiKey(opts.dataDir)) saveChatGptAssignments({ ...currentChatGptAssignments(opts), [bot]: LOCAL_CHOICE }, opts.dataDir);
}

// ---- synthesis -----------------------------------------------------------------------------------------------

export function cleanSpeechText(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TTS_CHARS);
}

const inflight = new Map<string, Promise<Buffer>>();
let running = 0;
const waiting: (() => void)[] = [];

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  while (running >= 2) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

function runPiper(text: string, voice: VoiceDef, dir: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const rate = sampleRate(voice.model, dir);
    const piper = spawn(path.join(dir, "piper", "piper"), ["--model", modelPath(voice.model, dir), "--output_raw"], {
      cwd: path.join(dir, "piper"),
      stdio: ["pipe", "pipe", "ignore"],
    });
    const filters =
      voice.pitch === 1
        ? []
        : ["-af", `asetrate=${Math.round(rate * voice.pitch)},aresample=${rate},atempo=${(1 / voice.pitch).toFixed(4)}`];
    const ffmpeg = spawn(
      "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-f", "s16le", "-ar", String(rate), "-ac", "1", "-i", "pipe:0", ...filters, "-b:a", "48k", "-f", "mp3", "pipe:1"],
      { stdio: ["pipe", "pipe", "ignore"] }
    );
    const chunks: Buffer[] = [];
    let failed = false;
    const fail = (err: Error) => {
      if (failed) return;
      failed = true;
      clearTimeout(timer);
      piper.kill("SIGKILL");
      ffmpeg.kill("SIGKILL");
      reject(err);
    };
    const timer = setTimeout(() => fail(new Error("Vorlesen dauert zu lange.")), 60_000);
    piper.on("error", fail);
    ffmpeg.on("error", fail);
    ffmpeg.stdin.on("error", () => undefined);
    piper.stdin.on("error", () => undefined);
    piper.stdout.pipe(ffmpeg.stdin);
    ffmpeg.stdout.on("data", (c: Buffer) => chunks.push(c));
    piper.on("close", (code) => {
      if (code !== 0) fail(new Error(`Piper beendet mit Code ${code}.`));
    });
    ffmpeg.on("close", (code) => {
      if (failed) return;
      clearTimeout(timer);
      const body = Buffer.concat(chunks);
      // fail() also stops Piper, which may still be writing
      if (code !== 0 || body.length === 0) fail(new Error("Audio konnte nicht erzeugt werden."));
      else resolve(body);
    });
    piper.stdin.end(`${text}\n`);
  });
}

function cacheDir(dataDir = getPushDataDir()): string {
  return path.join(dataDir, "tts-cache");
}

function pruneCache(dir: string): void {
  try {
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".mp3"))
      .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => a.t - b.t);
    for (const { f } of files.slice(0, Math.max(0, files.length - MAX_CACHE_FILES))) fs.rmSync(path.join(dir, f), { force: true });
  } catch {
    // ignore
  }
}

/** MP3 for one piece of text in one voice; identical requests are served from the disk cache. */
export async function synthesize(text: string, voiceId: string, opts: { dir?: string; dataDir?: string; fallbackId?: string } = {}): Promise<Buffer> {
  const dir = opts.dir ?? piperDir();
  const openAiVoice = OPENAI_VOICES.find((v) => v.id === voiceId);
  const key = openAiVoice ? getOpenAiKey(opts.dataDir) : null;
  const installed = availableVoices(dir);
  const piperFallback = installed.find((v) => v.id === opts.fallbackId) ?? installed[0];
  if (openAiVoice && key) {
    try {
      return await synthesizeWith(text, openAiVoice, () => runOpenAi(cleanSpeechText(text), openAiVoice, key), opts.dataDir);
    } catch (err) {
      // no credit, wrong key, OpenAI down: read with a local voice instead of not at all
      if (!piperFallback) throw err;
      return synthesize(text, piperFallback.id, opts);
    }
  }
  const voice = availableVoices(dir).find((v) => v.id === voiceId) ?? (openAiVoice ? piperFallback : undefined);
  if (!voice) throw new Error("Stimme nicht installiert.");
  return synthesizeWith(text, voice, () => runPiper(cleanSpeechText(text), voice, dir), opts.dataDir);
}

async function synthesizeWith(text: string, voice: VoiceDef, render: () => Promise<Buffer>, dataDir?: string): Promise<Buffer> {
  const clean = cleanSpeechText(text);
  if (!clean) throw new Error("Kein Text zum Vorlesen.");
  const cacheTag = voice.engine === "openai" ? `${voice.id}\n${getOpenAiTtsModel()}` : voice.id;
  const key = crypto.createHash("sha1").update(`${cacheTag}\n${clean}`).digest("hex");
  const cdir = cacheDir(dataDir);
  const file = path.join(cdir, `${key}.mp3`);
  try {
    const hit = fs.readFileSync(file);
    const now = new Date();
    fs.utimesSync(file, now, now);
    return hit;
  } catch {
    // not cached yet
  }
  const pending = inflight.get(key);
  if (pending) return pending;
  const job = withSlot(render)
    .then((body) => {
      try {
        fs.mkdirSync(cdir, { recursive: true, mode: 0o700 });
        const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
        fs.writeFileSync(tmp, body, { mode: 0o600 });
        fs.renameSync(tmp, file);
        pruneCache(cdir);
      } catch {
        // cache is optional
      }
      return body;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

// ---- HTTP ----------------------------------------------------------------------------------------------------

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 32 * 1024) return {};
    chunks.push(buf);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * GET  /api/pocket/tts/voices        -> { available, voices: [{id,label}], assignments: {bot: voiceId} }
 * PUT  /api/pocket/tts/voices        { bot, voice }  -> same as GET
 * POST /api/pocket/tts               { text, voice } | { text, bot }  -> audio/mpeg
 */
export async function handlePocketTtsRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig, pathname: string): Promise<boolean> {
  if (!(await verifyHermesSession(req, config))) {
    sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }
  const method = (req.method || "GET").toUpperCase();
  const voicesPayload = () => {
    const voices = selectableVoices();
    return {
      ok: true,
      available: voices.length > 0,
      voices: voices.map((v) => ({ id: v.id, label: v.label, engine: v.engine ?? "piper" })),
      ...(() => {
        const { voices: assignments, fallback } = effectiveAssignments();
        return { assignments, fallback };
      })(),
      openai: { configured: Boolean(getOpenAiKey()) },
    };
  };

  if (pathname === "/api/pocket/tts/openai-key") {
    if (method !== "PUT" && method !== "DELETE") {
      sendJson(res, 405, { error: "method_not_allowed" });
      return true;
    }
    if (!isSameOriginRequest(req)) {
      sendJson(res, 403, { error: "forbidden_origin" });
      return true;
    }
    if (method === "DELETE") {
      saveOpenAiKey(null);
      sendJson(res, 200, voicesPayload());
      return true;
    }
    const body = await readJsonBody(req);
    const key = typeof body.key === "string" ? body.key.trim() : "";
    if (!isValidOpenAiKeyFormat(key)) {
      sendJson(res, 400, { error: "bad_request", detail: "Das sieht nicht nach einem OpenAI-API-Schlüssel aus (beginnt mit sk-)." });
      return true;
    }
    const problem = await checkOpenAiKey(key);
    if (problem) {
      sendJson(res, 400, { error: "bad_key", detail: problem });
      return true;
    }
    saveOpenAiKey(key);
    sendJson(res, 200, voicesPayload());
    return true;
  }

  if (pathname === "/api/pocket/tts/voices") {
    if (method === "GET") {
      sendJson(res, 200, voicesPayload());
      return true;
    }
    if (method !== "PUT") {
      sendJson(res, 405, { error: "method_not_allowed" });
      return true;
    }
    if (!isSameOriginRequest(req)) {
      sendJson(res, 403, { error: "forbidden_origin" });
      return true;
    }
    const body = await readJsonBody(req);
    const bot = typeof body.bot === "string" ? body.bot.trim() : "";
    const voice = typeof body.voice === "string" ? body.voice : "";
    if (!SAFE_PROFILE_NAME_RE.test(bot) || !selectableVoices().some((v) => v.id === voice)) {
      sendJson(res, 400, { error: "bad_request", detail: "Unbekannter Bot oder unbekannte Stimme." });
      return true;
    }
    chooseVoice(bot, voice);
    sendJson(res, 200, voicesPayload());
    return true;
  }

  if (method !== "POST") {
    sendJson(res, 405, { error: "method_not_allowed" });
    return true;
  }
  if (!isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "forbidden_origin" });
    return true;
  }
  const body = await readJsonBody(req);
  const text = typeof body.text === "string" ? body.text : "";
  let voice = typeof body.voice === "string" ? body.voice : "";
  let fallbackId: string | undefined;
  if (!voice && typeof body.bot === "string") {
    const { voices, fallback } = effectiveAssignments();
    voice = voices[body.bot.trim()] ?? "";
    fallbackId = fallback[body.bot.trim()];
  }
  if (!voice) voice = availableVoices()[0]?.id ?? "";
  try {
    const audio = await synthesize(text, voice, { fallbackId });
    const isWav = audio.length >= 4 && audio.subarray(0, 4).toString("ascii") === "RIFF";
    res.writeHead(200, {
      "Content-Type": isWav ? "audio/wav" : "audio/mpeg",
      "Content-Length": String(audio.length),
      "Cache-Control": "private, max-age=86400",
    });
    res.end(audio);
  } catch (err) {
    sendJson(res, 503, { error: "tts_failed", detail: err instanceof Error ? err.message : "Vorlesen fehlgeschlagen." });
  }
  return true;
}
