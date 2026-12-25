import type { HermesChatMessage } from "../../shared/types";
import {
  detectBotBrowserHelp,
  detectBotSecretForm,
  detectBotVaultRequest,
  detectBotVerifyRequest,
  type DetectedSecretForm,
  type DetectedVaultRequest,
  type DetectedVerifyRequest,
} from "./secretDetection";
import { toTimestampMs } from "./format";
import { isInternalBotNoiseMessage } from "./unreadStore";

export interface OpenAsk {
  /** Stays the same when the stored message replaces the live one. */
  key: string;
  form?: DetectedSecretForm;
  vault?: DetectedVaultRequest;
}

function askIn(text: string): OpenAsk | null {
  if (!/\[(?:SECRET_REQUEST|VAULT_REQUEST):/i.test(text)) return null;
  const vault = detectBotVaultRequest(text);
  if (vault?.explicit) return { key: `v:${vault.kind}:${vault.origin ?? ""}:${vault.prompt}`, vault };
  const form = detectBotSecretForm(text);
  if (form?.explicit) return { key: `s:${form.fields.map((f) => f.keyName).join(",")}:${text.length}`, form };
  return null;
}

type AskMessage = Pick<HermesChatMessage, "role" | "content" | "streaming" | "timestamp">;
const HOUR = 3_600_000;

/** An old question nobody answered must not come back as a card weeks later. */
export function isRecentAsk(at: number | string | null | undefined, hours: number): boolean {
  const ms = toTimestampMs(at);
  return ms === null || Date.now() - ms < hours * HOUR;
}

/**
 * What a bot asked for and still waits for: everything after the user's last own message counts, so the
 * question is there when the chat is opened later, and routine reports in between do not hide it.
 */
function findOpen<T>(messages: AskMessage[], hours: number, detect: (text: string) => T | null): T | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.role === "user" && !isInternalBotNoiseMessage(m)) return null;
    if (m.role !== "assistant" || m.streaming) continue;
    const found = detect(m.content || "");
    if (found) return isRecentAsk(m.timestamp, hours) ? found : null;
  }
  return null;
}

export const LOGIN_HOURS = 7 * 24;
export const BROWSER_HELP_HOURS = 48;

/** A login (PIN, password, card for the vault). */
export const findOpenAsk = (messages: AskMessage[]): OpenAsk | null => findOpen(messages, LOGIN_HOURS, askIn);

/** Help in the live browser (robot check, consent). */
export const findOpenBrowserHelp = (messages: AskMessage[]): { key: string; hint: string } | null =>
  findOpen(messages, BROWSER_HELP_HOURS, (text) => {
    const help = detectBotBrowserHelp(text);
    return help && { key: `${help.prompt}:${text.length}`, hint: help.prompt };
  });

/** A code or an approval in another app; those run out quickly. */
export const findOpenVerify = (messages: AskMessage[]): (DetectedVerifyRequest & { key: string }) | null =>
  findOpen(messages, 0.5, (text) => {
    const verify = detectBotVerifyRequest(text);
    return verify && { ...verify, key: `${verify.kind}:${verify.prompt}:${text.length}` };
  });

/** What the bot reads once the user is done in its browser. */
export const BROWSER_DONE =
  "Ich bin im Browser fertig (Anmeldung oder Schritt erledigt). Schau dir den aktuellen Stand im Browser an und mach genau dort weiter, wo du aufgehört hast.";

/** Same question in a group, where one event is one message. */
export const askInText = (text: string): DetectedSecretForm | null => askIn(text)?.form ?? null;

/** What the bot reads after saving. Never holds the value itself. */
export function secretSavedText(keys: string[]): string {
  return `🔒 Gespeichert: ${keys.map((k) => `\`${k}\``).join(", ")} (in deiner Profil-\`.env\`). Mach bitte direkt weiter.`;
}

export const ONE_PASSWORD_KEY = "OP_SERVICE_ACCOUNT_TOKEN";
/** 1Password's service account tokens are recognisable, so nobody has to say what it is. */
export const isOnePasswordToken = (value: string): boolean => /^ops_[A-Za-z0-9_=-]{20,}$/.test(value.trim());
export const LOOK_IN_ONE_PASSWORD = "🔑 Liegt in 1Password. Bitte such dort noch einmal neu und mach dann weiter.";

/** "Nova Cockpit" → `NOVA_COCKPIT`: the user says what it is for, the app finds the name. */
export function keyFromPurpose(purpose: string): string {
  const key = purpose
    .trim()
    .toUpperCase()
    .replace(/Ä/g, "AE").replace(/Ö/g, "OE").replace(/Ü/g, "UE").replace(/ß|ẞ/g, "SS")
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^[^A-Z]+|_+$/g, "")
    .slice(0, 64);
  return /^[A-Z][A-Z0-9_]+$/.test(key) ? key : "";
}
