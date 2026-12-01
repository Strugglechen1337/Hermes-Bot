/**
 * "Neuer Chat mit Übergabe": before a long chat is replaced, the bot sums up what matters; the new chat starts with
 * that summary, so nothing open is forgotten while the context is small and fast again.
 */

export const HANDOVER_REQUEST =
  "📋 Übergabe für einen neuen Chat: Fasse kurz zusammen, was du im neuen Chat wissen musst – offene Aufgaben, laufende Themen, getroffene Entscheidungen und wichtige Fakten. Höchstens 10 Stichpunkte, keine Werkzeuge, keine Rückfragen, keine Einleitung.";

const MAX_SUMMARY = 4000;

/** Strips app tags and the bot's own pleasantries so only the summary is carried over. */
export function cleanHandoverSummary(text: string): string {
  return text
    .replace(/\[(?:SUMMARY|REACT|PACKAGE_CARD|DEAL_CARD|POCKET_PAGE|CHECKLIST|VERIFY_REQUEST|BROWSER_HELP):[^\]]*\]/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_SUMMARY);
}

export function handoverMessage(summary: string): string {
  return `📋 Übergabe aus dem letzten Chat:\n\n${cleanHandoverSummary(summary)}\n\nDas ist der Stand für diesen Chat. Bestätige nur kurz in einem Satz.`;
}

export const LONG_CHAT_CONTEXT_PERCENT = 70;
export const LONG_CHAT_CRITICAL_CONTEXT_PERCENT = 85;
export const LONG_CHAT_MESSAGES = 450;
// entries in the store (tool steps included): the app itself only ever holds the newest 500 messages
export const LONG_CHAT_STORED_ENTRIES = 800;

export interface LongChatHintInput {
  isPrivateBot: boolean;
  autoHandoverEnabled: boolean;
  contextPercent: number | null | undefined;
  loadedMessages: number;
  storedEntries: number | null;
}

/**
 * Shows the manual "Langer Chat – wird langsamer" banner only when nightly auto-handover
 * does not cover the chat (private bots or auto-handover disabled), OR in an acute daytime
 * context emergency (>= 85% context full). Manual handover always remains available in the chat menu.
 */
export function shouldShowLongChatHint(input: LongChatHintInput): boolean {
  const pct = input.contextPercent ?? 0;
  if (pct >= LONG_CHAT_CRITICAL_CONTEXT_PERCENT) return true;
  if (input.autoHandoverEnabled && !input.isPrivateBot) return false;
  return (
    pct >= LONG_CHAT_CONTEXT_PERCENT ||
    input.loadedMessages >= LONG_CHAT_MESSAGES ||
    (input.storedEntries !== null && input.storedEntries >= LONG_CHAT_STORED_ENTRIES)
  );
}
