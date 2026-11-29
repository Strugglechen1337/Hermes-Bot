/** Emojis offered in the message menu: the quick row, and more behind "+". The server accepts exactly these. */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "🔥", "✅", "🙏"] as const;
export const MORE_REACTIONS = ["👎", "😮", "😢", "🤔", "👀", "🎉", "💯", "😍", "🥳", "🤝", "💪", "😅"] as const;
export const ALL_REACTIONS: readonly string[] = [...QUICK_REACTIONS, ...MORE_REACTIONS];
