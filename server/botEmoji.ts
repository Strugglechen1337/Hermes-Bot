/**
 * A fixed emoji per bot for push banners. iOS always shows the app icon on a web push, so the emoji in
 * front of the name is what tells the bots apart at a glance. Chosen from the bot's name and role words
 * (Einkauf → 🛒, Recherche → 🔎 …); a bot without such a word gets a stable pick from a small set.
 */

const KEYWORDS: [RegExp, string][] = [
  [/einkauf|shop|kauf|deal|preis/, "🛒"],
  [/recherch|research|such/, "🔎"],
  [/kalender|calendar|termin/, "📅"],
  [/news|nachricht|zeitung/, "📰"],
  [/coding|code|dev|program/, "💻"],
  [/(^|[-_ ])it([-_ ]|$)|admin|server|technik/, "🛠️"],
  [/chief|chef|boss|lead/, "🧭"],
  [/finanz|finance|geld|money/, "💶"],
  [/fitness|sport|gesund|health/, "💪"],
  [/koch|rezept|food|essen/, "🍳"],
  [/reise|travel|urlaub/, "✈️"],
  [/mail|post/, "✉️"],
  [/home|haus|smart/, "🏠"],
];

const FALLBACK = ["🌸", "🌙", "⭐", "🍀", "🦋", "🌊", "🔮", "🌻", "🍒", "🪐"];

export function botPushEmoji(profileName: string, displayName = ""): string {
  const name = (profileName || "").trim().toLowerCase();
  if (!name) return "";
  if (name === "default") return "🪽";
  const haystack = `${name} ${(displayName || "").toLowerCase()}`;
  for (const [re, emoji] of KEYWORDS) if (re.test(haystack)) return emoji;
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  return FALLBACK[hash % FALLBACK.length];
}

/** "🛒 Mia" — leaves a title alone that already starts with this emoji. */
export function withBotEmoji(title: string, profileName: string, displayName = ""): string {
  const emoji = botPushEmoji(profileName, displayName);
  if (!emoji || title.startsWith(emoji)) return title;
  return `${emoji} ${title}`;
}
