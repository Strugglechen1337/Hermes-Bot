import { spawn } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { readCanonicalChatId } from "./botChat.js";
import { dispatchPushNotification, getPushBlockReason, isBotPrivateOnServer } from "./push.js";
import { discoverHermesProfileDbs } from "./pushWatcher.js";
import { readJsonBody, resolveHermesBinary, verifyShortcutBearer } from "./shortcuts.js";

/**
 * Sharing from other apps (`POST /api/pocket/share`), called by an iOS Shortcut in the share sheet:
 * - Same Bearer token as `/api/pocket/shortcut`; private bots are blocked.
 * - The text lands in the bot's normal chat. The request is answered at once, the bot works in the
 *   background, and the push watcher reports its answer like any other.
 * - Every reply is plain text, because the Shortcut shows it as it is.
 */

const MAX_TEXT = 8000;
const MAX_NOTE = 1000;
const MAX_WAITING = 10;
/** Hermes itself waits up to 30 minutes for a running turn of the same chat. */
const RUN_TIMEOUT_MS = 45 * 60_000;
const RETRY_DELAYS_MS = [5_000, 15_000, 30_000, 60_000, 120_000];

export interface ShareRunResult {
  ok: boolean;
  /** Hermes refused before anything was sent, because the chat is open elsewhere: safe to try again. */
  refused: boolean;
}
export type ShareRunner = (bot: string, sessionId: string | null, text: string) => Promise<ShareRunResult>;

function hermesHome(): string {
  return process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
}

/** Bots that may receive shared content, with the name the app shows. */
export function shareTargets(): { id: string; name: string }[] {
  return discoverHermesProfileDbs(hermesHome())
    .filter((t) => !isBotPrivateOnServer(t.profileName))
    .map((t) => ({ id: t.profileName, name: t.displayName }));
}

/** Accepts the profile id as well as the shown name, so that the Shortcut can list readable names. */
export function findShareTarget(
  wanted: string,
  targets: { id: string; name: string }[]
): { id: string; name: string } | null {
  const key = wanted.trim().toLowerCase();
  if (!key) return null;
  return (
    targets.find((t) => t.id.toLowerCase() === key) ?? targets.find((t) => t.name.trim().toLowerCase() === key) ?? null
  );
}

export function buildShareMessage(text: string, note: string): string {
  return `${note || "Das habe ich gerade mit dir geteilt:"}\n\n${text}`;
}

/** Arguments for one quiet turn in the stored chat; the text itself goes through stdin, never through a shell. */
export function shareArgs(sessionId: string | null): string[] {
  const target = sessionId ? ["--resume", sessionId] : ["-c", "Bot Chat", "--create-if-missing", "--source", "gui"];
  return ["chat", "-Q", "--query-file", "-", ...target];
}

const runHermes: ShareRunner = (bot, sessionId, text) =>
  new Promise((resolve) => {
    const env: NodeJS.ProcessEnv = { ...process.env, HERMES_HOME: hermesHome() };
    if (bot !== "default") {
      env.HERMES_PROFILE = bot;
      env.HERMES_HOME = path.join(hermesHome(), "profiles", bot);
    }
    const child = spawn(resolveHermesBinary(), shareArgs(sessionId), {
      env,
      stdio: ["pipe", "ignore", "pipe"],
      timeout: RUN_TIMEOUT_MS,
    });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString("utf8")).slice(-8000);
    });
    child.stdin.on("error", () => undefined);
    child.on("error", () => resolve({ ok: false, refused: false }));
    child.on("close", (code) =>
      resolve({ ok: code === 0, refused: code !== 0 && stderr.includes("hermes-refusal-reason:") })
    );
    child.stdin.end(text);
  });

const queues = new Map<string, { tail: Promise<void>; waiting: number }>();

async function reportFailure(bot: { id: string; name: string }, delivered: boolean): Promise<void> {
  if (getPushBlockReason(bot.id) !== null) return;
  await dispatchPushNotification({
    title: bot.name,
    body: delivered
      ? "Beim Bearbeiten deines geteilten Inhalts ist etwas schiefgegangen. Tippe, um nachzusehen."
      : "Dein geteilter Inhalt ist nicht angekommen, der Chat war belegt. Bitte noch einmal teilen.",
    bot: bot.id,
    tag: `hermes-share-${bot.id}`,
  });
}

async function deliver(
  bot: { id: string; name: string },
  text: string,
  run: ShareRunner,
  delays: number[]
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    const sessionId = await readCanonicalChatId(bot.id, "Bot Chat", { hermesHome: hermesHome() }).catch(() => null);
    const result = await run(bot.id, sessionId, text);
    if (result.ok) return;
    if (result.refused && attempt < delays.length) {
      await new Promise((r) => setTimeout(r, delays[attempt]));
      continue;
    }
    console.warn(`[hermes-pocket] Shared content failed (refused=${result.refused})`);
    await reportFailure(bot, !result.refused);
    return;
  }
}

/** One after the other per bot. Returns null when too much is waiting already. */
export function enqueueShare(
  bot: { id: string; name: string },
  text: string,
  run: ShareRunner = runHermes,
  delays: number[] = RETRY_DELAYS_MS
): Promise<void> | null {
  const queue = queues.get(bot.id) ?? { tail: Promise.resolve(), waiting: 0 };
  if (queue.waiting >= MAX_WAITING) return null;
  queue.waiting += 1;
  queue.tail = queue.tail
    .then(() => deliver(bot, text, run, delays))
    .catch(() => undefined)
    .finally(() => {
      queue.waiting -= 1;
      if (queue.waiting === 0) queues.delete(bot.id);
    });
  queues.set(bot.id, queue);
  return queue.tail;
}

function sendText(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(text);
}

export async function handlePocketShareRoute(
  req: IncomingMessage,
  res: ServerResponse,
  run: ShareRunner = runHermes
): Promise<boolean> {
  const done = (status: number, text: string) => {
    sendText(res, status, text);
    return true;
  };
  if ((req.method || "GET").toUpperCase() !== "POST") return done(405, "Im Kurzbefehl muss die Methode POST sein.");
  if (!verifyShortcutBearer(req.headers.authorization)) {
    return done(401, "Der Schlüssel stimmt nicht. Bitte in Hermes Bots neu kopieren.");
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return err instanceof Error && err.message === "BODY_TOO_LARGE"
      ? done(413, "Das ist zu lang zum Teilen.")
      : done(400, "Der Kurzbefehl hat keine lesbaren Daten geschickt.");
  }
  const field = (key: string) => (typeof body[key] === "string" ? (body[key] as string).trim() : "");
  const text = field("text");
  const note = field("note");
  if (!text) return done(400, "Es kam nichts zum Teilen an.");
  if (text.length > MAX_TEXT || note.length > MAX_NOTE) return done(413, "Das ist zu lang zum Teilen.");

  const bot = findShareTarget(field("bot"), shareTargets());
  // Private bots get the same answer as unknown ones, so nothing about them leaks.
  if (!bot) return done(404, "Diesen Bot gibt es nicht. Bitte den Namen im Kurzbefehl prüfen.");
  if (!enqueueShare(bot, buildShareMessage(text, note), run)) {
    return done(429, `Bei ${bot.name} wartet schon zu viel. Bitte später noch einmal.`);
  }
  return done(202, `An ${bot.name} geschickt.`);
}
