/**
 * When the user reacts to a bot's message with an emoji, the bot gets a short hidden note right away and decides
 * itself whether to answer (an emoji back with [REACT: …], a short sentence, or [SILENT]). The note starts with a
 * fixed marker so the app never shows it as a chat bubble.
 */

export const REACTION_NOTICE_PREFIX = "[REAKTION]";

export function isReactionNotice(text: string | null | undefined): boolean {
  return (text || "").trimStart().startsWith(REACTION_NOTICE_PREFIX);
}

function excerpt(text: string, max = 160): string {
  const flat = text
    .replace(/\[(?:POCKET_PAGE|PACKAGE_CARD|DEAL_CARD|SECRET_REQUEST|VAULT_REQUEST|CHECKLIST|REACT):[^\]]*\]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** One note for one or more reactions given in quick succession. */
export function buildReactionNotice(items: { emoji: string; text: string }[], author = "Der Nutzer"): string {
  const lines = items.map((i) => `${i.emoji} auf „${excerpt(i.text)}“`);
  return (
    `${REACTION_NOTICE_PREFIX} ${author} hat auf deine Nachricht mit einem Emoji reagiert: ${lines.join("; ")}. ` +
    `Das ist keine neue Frage. Reagiere so, wie es menschlich passt: mit einem Emoji zurück ([REACT: …]), ` +
    `mit einem sehr kurzen Satz, oder gar nicht ([SILENT]). Keine langen Antworten, keine Werkzeuge.`
  );
}
