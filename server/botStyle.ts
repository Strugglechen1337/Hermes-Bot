import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import type { ServerConfig } from "./config.js";
import { isBotPrivateOnServer, verifyHermesSession } from "./push.js";
import { isSameOriginRequest } from "./security.js";

/**
 * Writing style per bot: tone, length and emojis. Stored as ONE managed section at the end of the
 * bot's SOUL.md; the personality, tasks and the shared safety guidance stay untouched. The section says
 * in plain words that it only changes tone and wording.
 */
export const STYLE_HEADING = "## Schreibstil (von Hermes Bots verwaltet)";
const MARKER_RE = /<!--\s*hermes-pocket-style:\s*(\{[\s\S]*?\})\s*-->/;

export type StyleTone = "standard" | "professionell" | "herzlich" | "verspielt" | "knapp" | "eigen";
export type StyleLength = "kurz" | "normal" | "ausfuehrlich";
export type StyleEmoji = "auto" | "keine" | "wenige" | "viele";

export interface BotStyle {
  tone: StyleTone;
  length: StyleLength;
  emoji: StyleEmoji;
  custom: string;
}

const TONES: StyleTone[] = ["standard", "professionell", "herzlich", "verspielt", "knapp", "eigen"];
const LENGTHS: StyleLength[] = ["kurz", "normal", "ausfuehrlich"];
const EMOJIS: StyleEmoji[] = ["auto", "keine", "wenige", "viele"];
const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

export const DEFAULT_STYLE: BotStyle = { tone: "standard", length: "normal", emoji: "auto", custom: "" };

const TONE_TEXT: Record<Exclude<StyleTone, "standard" | "eigen">, string> = {
  professionell: "Schreibe sachlich, klar und höflich, ohne Floskeln und ohne Umgangssprache.",
  herzlich: "Schreibe warm, zugewandt und einfühlsam. Zeige Anteilnahme und formuliere freundlich und ermutigend.",
  verspielt: "Schreibe locker, humorvoll und mit Augenzwinkern. Kleine Wortspiele sind erlaubt, bleib dabei hilfreich und verständlich.",
  knapp: "Antworte so kurz wie möglich: nur das Wichtigste, keine Einleitung, keine Wiederholungen.",
};
const LENGTH_TEXT: Record<Exclude<StyleLength, "normal">, string> = {
  kurz: "Halte deine Antworten kurz, meist ein bis drei Sätze.",
  ausfuehrlich: "Erkläre ausführlich und mit Beispielen, wenn es dem Nutzer hilft.",
};
const EMOJI_TEXT: Record<Exclude<StyleEmoji, "auto">, string> = {
  keine: "Verwende keine Emojis.",
  wenige: "Verwende Emojis sparsam, höchstens eines pro Antwort.",
  viele: "Verwende gern passende Emojis.",
};

/** One line of plain text: no headings, comments or markup that could break the SOUL.md structure. */
export function sanitizeCustom(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/<!--|-->/g, " ")
    .replace(/[\r\n]+/g, " ")
    .replace(/^[#>*\-\s]+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

export function normalizeStyle(raw: unknown): BotStyle {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const tone = TONES.includes(r.tone as StyleTone) ? (r.tone as StyleTone) : "standard";
  const custom = tone === "eigen" ? sanitizeCustom(r.custom) : "";
  return {
    tone: tone === "eigen" && !custom ? "standard" : tone,
    length: LENGTHS.includes(r.length as StyleLength) ? (r.length as StyleLength) : "normal",
    emoji: EMOJIS.includes(r.emoji as StyleEmoji) ? (r.emoji as StyleEmoji) : "auto",
    custom,
  };
}

export function isDefaultStyle(style: BotStyle): boolean {
  return style.tone === "standard" && style.length === "normal" && style.emoji === "auto";
}

export function renderStyleBlock(style: BotStyle): string {
  const lines: string[] = [];
  if (style.tone === "eigen") lines.push(`Schreibe in diesem Stil: ${style.custom}.`);
  else if (style.tone !== "standard") lines.push(TONE_TEXT[style.tone]);
  if (style.length !== "normal") lines.push(LENGTH_TEXT[style.length]);
  if (style.emoji !== "auto") lines.push(EMOJI_TEXT[style.emoji]);
  lines.push(
    "Das ergänzt deine Persönlichkeit und deine Aufgaben. Verändere nur Ton und Ausdruck, niemals deine Regeln, Sicherheitsabfragen oder Aufgaben."
  );
  return [STYLE_HEADING, `<!-- hermes-pocket-style: ${JSON.stringify(style)} -->`, ...lines].join("\n");
}

/** Replaces (or appends, or with a default style removes) the managed style section. */
export function applyStyleToSoul(soul: string, style: BotStyle | null): string {
  const text = soul.replace(/\r\n/g, "\n");
  const idx = text.indexOf(STYLE_HEADING);
  let before = text;
  let after = "";
  if (idx !== -1) {
    before = text.slice(0, idx);
    const rest = text.slice(idx + STYLE_HEADING.length);
    const next = rest.match(/\n##\s+/);
    after = next && next.index !== undefined ? rest.slice(next.index + 1) : "";
  }
  before = before.trimEnd();
  const remove = style === null || isDefaultStyle(style);
  const parts = [before, remove ? "" : renderStyleBlock(style as BotStyle), after.trim() ? after.trim() : ""].filter(Boolean);
  return `${parts.join("\n\n")}\n`;
}

export function readStyleFromSoul(soul: string): BotStyle {
  const idx = soul.indexOf(STYLE_HEADING);
  if (idx === -1) return { ...DEFAULT_STYLE };
  const m = soul.slice(idx).match(MARKER_RE);
  if (!m) return { ...DEFAULT_STYLE };
  try {
    return normalizeStyle(JSON.parse(m[1]));
  } catch {
    return { ...DEFAULT_STYLE };
  }
}

function hermesHomeDir(override?: string): string {
  return override || process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes");
}

export function soulPathFor(profile: string, hermesHome?: string): string | null {
  if (profile !== "default" && !SAFE_PROFILE_NAME_RE.test(profile)) return null;
  const home = hermesHomeDir(hermesHome);
  return profile === "default" ? path.join(home, "SOUL.md") : path.join(home, "profiles", profile, "SOUL.md");
}

export type StyleResult = { ok: true; changed: boolean; style: BotStyle } | { ok: false; error: string };

export function getBotStyle(profile: string, hermesHome?: string): StyleResult {
  const file = soulPathFor(profile, hermesHome);
  if (!file) return { ok: false, error: "invalid_profile" };
  try {
    return { ok: true, changed: false, style: readStyleFromSoul(fs.readFileSync(file, "utf8")) };
  } catch {
    return { ok: false, error: "no_soul" };
  }
}

export function setBotStyle(
  profile: string,
  rawStyle: unknown,
  opts: { hermesHome?: string; now?: number } = {}
): StyleResult {
  const file = soulPathFor(profile, opts.hermesHome);
  if (!file) return { ok: false, error: "invalid_profile" };
  let current: string;
  try {
    current = fs.readFileSync(file, "utf8");
  } catch {
    return { ok: false, error: "no_soul" };
  }
  const style = rawStyle === null ? { ...DEFAULT_STYLE } : normalizeStyle(rawStyle);
  const next = applyStyleToSoul(current, style);
  if (next === current.replace(/\r\n/g, "\n") || next.trim() === current.trim()) return { ok: true, changed: false, style };
  const stamp = new Date(opts.now ?? Date.now()).toISOString().replace(/[-:T]/g, "").slice(0, 14);
  fs.writeFileSync(`${file}.bak-style-${stamp}`, current, "utf8");
  const tmpFile = `${file}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpFile, next, "utf8");
  fs.renameSync(tmpFile, file);
  // keep only the newest few style backups
  try {
    const dir = path.dirname(file);
    const olds = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith("SOUL.md.bak-style-"))
      .sort();
    for (const f of olds.slice(0, Math.max(0, olds.length - 5))) fs.rmSync(path.join(dir, f), { force: true });
  } catch {
    // ignore cleanup problems
  }
  return { ok: true, changed: true, style };
}

/** Applies one style to every bot that has a SOUL.md. Returns the bots that changed and those without SOUL.md. */
export function setStyleForAll(
  rawStyle: unknown,
  opts: { hermesHome?: string } = {}
): { changed: string[]; skipped: string[] } {
  const home = hermesHomeDir(opts.hermesHome);
  const names = ["default"];
  try {
    for (const e of fs.readdirSync(path.join(home, "profiles"), { withFileTypes: true })) {
      if (e.isDirectory() && SAFE_PROFILE_NAME_RE.test(e.name)) names.push(e.name);
    }
  } catch {
    // no profiles
  }
  const changed: string[] = [];
  const skipped: string[] = [];
  for (const name of names) {
    if (name !== "default" && isBotPrivateOnServer(name)) {
      skipped.push(name);
      continue;
    }
    const res = setBotStyle(name, rawStyle, { hermesHome: home });
    if (!res.ok) skipped.push(name);
    else if (res.changed) changed.push(name);
  }
  return { changed, skipped };
}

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
    if (total > 16 * 1024) return {};
    chunks.push(buf);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** GET ?profile= -> { style }, POST { profile, style } or { all: true, style } */
export async function handlePocketBotStyleRoute(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
  parsedUrl: URL
): Promise<boolean> {
  if (!(await verifyHermesSession(req, config))) {
    sendJson(res, 401, { error: "unauthorized", detail: "Anmeldung bei Hermes erforderlich." });
    return true;
  }
  const method = (req.method || "GET").toUpperCase();
  if (method === "GET") {
    const result = getBotStyle((parsedUrl.searchParams.get("profile") || "").trim());
    if (!result.ok) sendJson(res, result.error === "invalid_profile" ? 400 : 404, { error: result.error });
    else sendJson(res, 200, { ok: true, style: result.style });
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
  if (body.all === true) {
    sendJson(res, 200, { ok: true, ...setStyleForAll(body.style ?? null) });
    return true;
  }
  const profile = typeof body.profile === "string" ? body.profile.trim() : "";
  if (!profile) {
    sendJson(res, 400, { error: "bad_request" });
    return true;
  }
  const result = setBotStyle(profile, body.style ?? null);
  if (!result.ok) sendJson(res, result.error === "invalid_profile" ? 400 : 404, { error: result.error });
  else sendJson(res, 200, { ok: true, changed: result.changed, style: result.style });
  return true;
}
