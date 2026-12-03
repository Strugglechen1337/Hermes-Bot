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
    `Das ist keine neue Aufgabe, aber antworte gern lebendig wie im echten Chat: mit einem passenden Emoji zurück ([REACT: …]) ` +
    `und/oder einem kurzen, natürlichen Satz mit Emoji. Nutze [SILENT] nur bei neutralen Haken wie ✅, wenn wirklich nichts passt. ` +
    `Keine langen Antworten, keine Werkzeuge.`
  );
}

/**
 * Maps bot `[REACT: ...]` directives onto the right message index:
 * - Normally onto the immediately preceding visible user message.
 * - If the bot is replying to a hidden `[REAKTION]` notice (because the user
 *   reacted to a bot message), onto the bot's own preceding visible message so
 *   the reaction back appears right where the user is looking.
 */
export function mapBotReactionsToMessageIndices<
  T extends { role: string; content?: string }
>(
  messages: T[],
  extractReactions: (text: string) => string[],
  isInternalNoise: (msg: T) => boolean
): Record<number, string[]> {
  const map: Record<number, string[]> = {};
  let lastUserIdx = -1;
  let lastVisibleAssistantIdx = -1;
  let lastTurnWasReactionNotice = false;

  messages.forEach((m, idx) => {
    const content = m.content || "";
    if (m.role === "user") {
      if (isReactionNotice(content)) {
        lastTurnWasReactionNotice = true;
      } else if (!isInternalNoise(m)) {
        lastUserIdx = idx;
        lastTurnWasReactionNotice = false;
      }
      return;
    }
    if (m.role === "assistant" && content) {
      const emojis = extractReactions(content);
      if (emojis.length > 0) {
        const targetIdx =
          lastTurnWasReactionNotice && lastVisibleAssistantIdx >= 0
            ? lastVisibleAssistantIdx
            : lastUserIdx;
        if (targetIdx >= 0) {
          map[targetIdx] = Array.from(new Set([...(map[targetIdx] || []), ...emojis]));
        }
      }
      const withoutReactions = content.replace(/\[REACT:\s*[^\]]+\]/gi, "").trim();
      if (withoutReactions && !/^(?:\[SILENT\]|NO_REPLY)$/i.test(withoutReactions)) {
        lastVisibleAssistantIdx = idx;
      }
      lastTurnWasReactionNotice = false;
    }
  });
  return map;
}
