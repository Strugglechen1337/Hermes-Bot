import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { type ImageKind, buildImagePrompt, isImageOwner, randomLooks } from "../shared/imageStyles.js";
import type { ServerConfig } from "./config.js";
import {
  dispatchPushNotification,
  getPushDataDir,
  hasActivePushSubscriptions,
  isBotPrivateOnServer,
  verifyHermesSession,
} from "./push.js";
import { isSameOriginRequest } from "./security.js";

/**
 * AI picture generation: a Hermes bot (the chief profile) is asked for pictures with its own
 * `image_generate` tool, which runs over the user's ChatGPT login. We run a few variants in parallel,
 * copy the results into the app's data folder and serve them for the user to pick from.
 */

const JOB_TTL_MS = 24 * 3600_000;
const MAX_RUNNING_JOBS = 2;
const RUN_TIMEOUT_MS = 200_000;
const KINDS = new Set<ImageKind>(["avatar", "group", "background"]);
const JOB_ID = /^[0-9a-f]{16}$/;
const MAX_IMAGES = 4;
/** An open picture window asks every 2.5 s. When nobody has asked for this long, nobody is looking. */
const WATCHED_MS = 8_000;

/** Whose pictures these are, so that a notification can say so and lead back there. */
export interface ImageNotice {
  /** See `isImageOwner`. */
  owner: string;
  /** "Bilder für <name>" */
  name: string;
}

export interface ImageJob {
  id: string;
  status: "running" | "done" | "error";
  images: string[];
  error?: string;
  createdAt: number;
  style: string;
  /** Missing for private bots, which never send a notification, and once the user has taken one of the pictures. */
  notice?: ImageNotice;
  /** When a picture window last asked about this job. */
  askedAt: number;
  /** A picture window knows how it ended. */
  seen: boolean;
}

const jobs = new Map<string, ImageJob>();

export function getImageDir(): string {
  return path.join(getPushDataDir(), "imagegen");
}

function hermesHome(): string {
  return process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
}

function resolveHermesBinary(): string {
  for (const bin of [process.env.HERMES_BIN?.trim(), path.join(os.homedir(), ".local", "bin", "hermes"), "/usr/local/bin/hermes"]) {
    if (bin && fs.existsSync(bin)) return bin;
  }
  return "hermes";
}

/** Picks the profile that asks for the picture: the chief bot when present, otherwise the default profile. */
function imageProfile(): string | null {
  const wanted = process.env.HERMES_POCKET_IMAGE_PROFILE?.trim() || "nova-chief";
  return fs.existsSync(path.join(hermesHome(), "profiles", wanted)) ? wanted : null;
}

/** Extracts the file path from a bot answer containing `MEDIA:/abs/path.png`. */
export function parseMediaPath(output: string): string | null {
  const m = output.match(/MEDIA:\s*(\/[^\s"'`]+\.(?:png|jpe?g|webp))/i);
  return m ? m[1] : null;
}

/** Only files inside the Hermes home count, so an answer can never point the server at another file. */
export function isInsideHermesHome(file: string, home = hermesHome()): boolean {
  try {
    const real = fs.realpathSync(file);
    const root = fs.realpathSync(home);
    return real === root || real.startsWith(root + path.sep);
  } catch {
    return false;
  }
}

/** True when a config.yaml text sets `image_gen.provider: openai-codex`. */
export function hasCodexImageProvider(configText: string): boolean {
  return /^image_gen:[^\S\n]*\n(?:[ \t]+.*\n)*?[ \t]+provider:\s*["']?openai-codex["']?\s*$/m.test(configText);
}

/** A Hermes update or reset may drop the setting; put it back before asking for pictures. */
function ensureImageProvider(): Promise<void> {
  return new Promise((resolve) => {
    const profile = imageProfile();
    const cfg = profile ? path.join(hermesHome(), "profiles", profile, "config.yaml") : path.join(hermesHome(), "config.yaml");
    try {
      if (hasCodexImageProvider(fs.readFileSync(cfg, "utf8"))) return resolve();
    } catch {
      return resolve();
    }
    const args = [...(profile ? ["-p", profile] : []), "config", "set", "image_gen.provider", "openai-codex"];
    execFile(resolveHermesBinary(), args, { timeout: 30_000, cwd: os.tmpdir() }, () => resolve());
  });
}

function runOne(prompt: string): Promise<{ file?: string; refusal?: string }> {
  return new Promise((resolve) => {
    const profile = imageProfile();
    const args = [...(profile ? ["-p", profile] : []), "-z", prompt];
    execFile(resolveHermesBinary(), args, { timeout: RUN_TIMEOUT_MS, maxBuffer: 2 * 1024 * 1024, cwd: os.tmpdir() }, (err, stdout) => {
      const out = String(stdout || "");
      const media = parseMediaPath(out);
      if (media && isInsideHermesHome(media)) return resolve({ file: media });
      const text = out.replace(/\s+/g, " ").trim().slice(0, 240);
      resolve({ refusal: text || (err ? "Die Bild-Erzeugung ist fehlgeschlagen." : "Kein Bild erhalten.") });
    });
  });
}

function pruneOldJobs(): void {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [id, job] of jobs) if (job.createdAt < cutoff) jobs.delete(id);
  try {
    for (const f of fs.readdirSync(getImageDir())) {
      const p = path.join(getImageDir(), f);
      if (fs.statSync(p).mtimeMs < cutoff) fs.rmSync(p, { force: true });
    }
  } catch {
    // none yet
  }
}

/** True when a notification may be sent about this job and at least one device receives it. */
function canAnnounce(job: ImageJob): boolean {
  if (!job.notice || !hasActivePushSubscriptions()) return false;
  const [kind, bot] = job.notice.owner.split(":");
  return kind !== "avatar" || !isBotPrivateOnServer(bot);
}

/** The job is over: tell whoever is not looking, because the phone is locked or the window was closed. */
function announce(job: ImageJob): void {
  const send = async () => {
    if (job.seen || !job.notice || !canAnnounce(job)) return;
    const ready = job.images.length;
    const { sent, failed } = await dispatchPushNotification({
      title: job.notice.name ? `Bilder für ${job.notice.name}` : "Deine Bilder",
      body:
        ready > 1
          ? `${ready} Vorschläge sind fertig. Tippe, um einen auszusuchen.`
          : ready === 1
            ? "Ein Vorschlag ist fertig. Tippe, um ihn anzusehen."
            : "Das hat leider nicht geklappt. Tippe, um es noch einmal zu versuchen.",
      tag: `hermes-images-${job.notice.owner}`,
      // The job and its style belong to the link: the device that opens it need not be the one that asked.
      url: `/?${new URLSearchParams({ image: job.notice.owner, job: job.id, style: job.style })}`,
    });
    console.log(`[hermes-pocket] Push about finished pictures (sent=${sent}, failed=${failed})`);
  };
  setTimeout(() => void send().catch(() => undefined), Math.max(0, job.askedAt + WATCHED_MS - Date.now())).unref();
}

export function startImageJob(
  kind: ImageKind,
  style: string,
  subject: string,
  count: number,
  { id = crypto.randomBytes(8).toString("hex"), notice }: { id?: string; notice?: ImageNotice } = {}
): ImageJob | null {
  const n = Math.max(1, Math.min(MAX_IMAGES, Math.round(count) || 3));
  const prompts: string[] = [];
  const looks = randomLooks(style, n);
  for (let i = 0; i < n; i++) {
    const p = buildImagePrompt(kind, style, subject, i, looks[i]);
    if (!p) return null;
    prompts.push(p);
  }
  pruneOldJobs();
  const now = Date.now();
  const job: ImageJob = { id, status: "running", images: [], createdAt: now, style, notice, askedAt: now, seen: false };
  // first the folder: when that fails, no job may stay "running" and block the next ones
  fs.mkdirSync(getImageDir(), { recursive: true });
  jobs.set(job.id, job);
  // Every picture is handed over as soon as it is done, so the app can show it and the real progress.
  const makeOne = async (prompt: string, i: number) => {
    const r = await runOne(prompt);
    if (!r.file) return r;
    const name = `${job.id}-${i}`;
    try {
      fs.copyFileSync(r.file, path.join(getImageDir(), `${name}${path.extname(r.file).toLowerCase()}`));
      job.images = [...job.images, name].sort();
    } catch {
      // skip this one
    }
    return r;
  };
  void ensureImageProvider().then(() => Promise.all(prompts.map(makeOne))).then((results) => {
    if (job.images.length > 0) job.status = "done";
    else {
      job.status = "error";
      job.error = results.find((r) => r.refusal)?.refusal || "Kein Bild erhalten.";
    }
  }).catch(() => {
    job.status = "error";
    job.error = "Die Bild-Erzeugung ist fehlgeschlagen.";
  }).finally(() => announce(job));
  return job;
}

export function findImageFile(name: string): string | null {
  if (!/^[0-9a-f]{16}-[0-3]$/.test(name)) return null;
  for (const ext of [".png", ".jpg", ".jpeg", ".webp"]) {
    const p = path.join(getImageDir(), `${name}${ext}`);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/** Jobs live in memory only; after a restart the pictures that were finished by then are still in the folder. */
function jobFromDisk(id: string): Pick<ImageJob, "status" | "images" | "error"> | null {
  const images = Array.from({ length: MAX_IMAGES }, (_, i) => `${id}-${i}`).filter((name) => findImageFile(name));
  return images.length > 0 ? { status: "done", images } : null;
}

const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}

/**
 * POST {id?, kind, style, subject?, count?, owner?, name?} -> {jobId}
 *   The same id again returns the job that already exists. With `owner`, a notification follows when nobody is looking.
 * GET ?job=<id>                         -> {status, images, error?, notify?} (images grows while the job is running)
 * GET ?file=<jobId-n>                   -> the picture
 * DELETE ?job=<id>                      -> no notification about this job any more; its pictures stay
 */
export async function handlePocketImageGenRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL
): Promise<boolean> {
  const method = (req.method || "GET").toUpperCase();
  if (!(await verifyHermesSession(req, config))) {
    sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }

  if (method === "GET") {
    const fileName = parsedUrl.searchParams.get("file");
    if (fileName !== null) {
      const file = findImageFile(fileName);
      if (!file) {
        sendJson(res, 404, { error: "not_found" });
        return true;
      }
      const bytes = fs.readFileSync(file);
      res.writeHead(200, {
        "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
        "Content-Length": String(bytes.length),
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(bytes);
      return true;
    }
    const jobId = parsedUrl.searchParams.get("job") || "";
    const job = jobs.get(jobId);
    const state = job ?? jobFromDisk(jobId);
    if (!state) {
      sendJson(res, 404, { error: "not_found", detail: "Auftrag unbekannt." });
      return true;
    }
    if (job) {
      job.askedAt = Date.now();
      job.seen = job.status !== "running";
    }
    sendJson(res, 200, {
      ok: true,
      status: state.status,
      images: state.images,
      ...(state.error ? { error: state.error } : {}),
      ...(job?.status === "running" && canAnnounce(job) ? { notify: true } : {}),
    });
    return true;
  }

  if (!isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "forbidden_origin", detail: "Cross-Origin-Anfrage abgelehnt." });
    return true;
  }

  if (method === "DELETE") {
    const job = jobs.get(parsedUrl.searchParams.get("job") || "");
    if (job) job.notice = undefined;
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (method === "POST") {
    let body: Record<string, unknown> = {};
    try {
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const c of req) {
        const b = Buffer.isBuffer(c) ? c : Buffer.from(c);
        total += b.length;
        if (total > 8192) throw new Error("too large");
        chunks.push(b);
      }
      const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      body = parsed as Record<string, unknown>;
    } catch {
      sendJson(res, 400, { error: "bad_request" });
      return true;
    }
    const kind = String(body.kind || "") as ImageKind;
    if (!KINDS.has(kind)) {
      sendJson(res, 400, { error: "bad_kind" });
      return true;
    }
    const wantedId = JOB_ID.test(String(body.id ?? "")) ? String(body.id) : undefined;
    // Asked again because a locked phone cut off the first answer.
    if (wantedId && jobs.has(wantedId)) {
      sendJson(res, 200, { ok: true, jobId: wantedId });
      return true;
    }
    if ([...jobs.values()].filter((j) => j.status === "running").length >= MAX_RUNNING_JOBS) {
      sendJson(res, 429, { error: "busy", detail: "Es läuft schon eine Bild-Erzeugung. Bitte kurz warten." });
      return true;
    }
    const owner = String(body.owner ?? "");
    const job = startImageJob(kind, String(body.style || ""), String(body.subject || ""), Number(body.count) || 3, {
      id: wantedId,
      notice: isImageOwner(owner)
        ? { owner, name: String(body.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60) }
        : undefined,
    });
    if (!job) {
      sendJson(res, 400, { error: "bad_style" });
      return true;
    }
    sendJson(res, 200, { ok: true, jobId: job.id });
    return true;
  }

  sendJson(res, 405, { error: "method_not_allowed" });
  return true;
}
