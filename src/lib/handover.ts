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
