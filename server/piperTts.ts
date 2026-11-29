import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import type { ServerConfig } from "./config.js";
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
  if (running >= 2) await new Promise<void>((r) => waiting.push(r));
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
      if (code !== 0 || body.length === 0) reject(new Error("Audio konnte nicht erzeugt werden."));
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
export async function synthesize(text: string, voiceId: string, opts: { dir?: string; dataDir?: string } = {}): Promise<Buffer> {
  const dir = opts.dir ?? piperDir();
  const voice = availableVoices(dir).find((v) => v.id === voiceId);
  if (!voice) throw new Error("Stimme nicht installiert.");
  const clean = cleanSpeechText(text);
  if (!clean) throw new Error("Kein Text zum Vorlesen.");
  const key = crypto.createHash("sha1").update(`${voice.id}\n${clean}`).digest("hex");
  const cdir = cacheDir(opts.dataDir);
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
  const job = withSlot(() => runPiper(clean, voice, dir))
    .then((body) => {
      try {
        fs.mkdirSync(cdir, { recursive: true, mode: 0o700 });
        fs.writeFileSync(file, body, { mode: 0o600 });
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
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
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
    const voices = availableVoices();
    return { ok: true, available: voices.length > 0, voices: voices.map((v) => ({ id: v.id, label: v.label })), assignments: currentAssignments() };
  };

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
    if (!SAFE_PROFILE_NAME_RE.test(bot) || !availableVoices().some((v) => v.id === voice)) {
      sendJson(res, 400, { error: "bad_request", detail: "Unbekannter Bot oder unbekannte Stimme." });
      return true;
    }
    saveAssignments({ ...currentAssignments(), [bot]: voice });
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
  if (!voice && typeof body.bot === "string") voice = currentAssignments()[body.bot.trim()] ?? "";
  if (!voice) voice = availableVoices()[0]?.id ?? "";
  try {
    const audio = await synthesize(text, voice);
    res.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": String(audio.length), "Cache-Control": "private, max-age=86400" });
    res.end(audio);
  } catch (err) {
    sendJson(res, 503, { error: "tts_failed", detail: err instanceof Error ? err.message : "Vorlesen fehlgeschlagen." });
  }
  return true;
}
