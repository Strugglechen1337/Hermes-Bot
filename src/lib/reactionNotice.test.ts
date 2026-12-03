import { describe, expect, it } from "vitest";
import { buildReactionNotice, isReactionNotice, mapBotReactionsToMessageIndices } from "./reactionNotice";
import { extractBotReactions } from "./secretDetection";
import { isInternalBotNoiseMessage } from "./unreadStore";

describe("reaction notes", () => {
  it("carries every emoji with a short, tag-free excerpt", () => {
    const note = buildReactionNotice([
      { emoji: "👍", text: "Bestellung ist raus [DEAL_CARD:x] " + "lang ".repeat(80) },
      { emoji: "🔥", text: "Zweite" },
    ]);
    expect(isReactionNotice(note)).toBe(true);
    expect(note).toContain("👍 auf „Bestellung ist raus");
    expect(note).toContain("🔥 auf „Zweite“");
    expect(note).not.toContain("DEAL_CARD");
    expect(note).toContain("[SILENT]");
  });

  it("is never shown as a chat bubble", () => {
    expect(isInternalBotNoiseMessage({ role: "user", content: buildReactionNotice([{ emoji: "❤️", text: "Hi" }]) })).toBe(true);
    expect(isInternalBotNoiseMessage({ role: "user", content: "Danke für die REAKTION" })).toBe(false);
  });

  it("maps bot reactions onto the user message normally, and onto the bot's own message when replying to a reaction notice", () => {
    const messages = [
      { role: "user" as const, content: "Ich habe den neuen Job bekommen!" },
      { role: "assistant" as const, content: "[REACT: 🎉] Mega, herzlichen Glückwunsch!" },
      { role: "assistant" as const, content: "Dein Morgenbriefing ist da!" },
      { role: "user" as const, content: buildReactionNotice([{ emoji: "❤️", text: "Dein Morgenbriefing ist da!" }]) },
      { role: "assistant" as const, content: "[REACT: 🥰]" },
    ];
    const mapped = mapBotReactionsToMessageIndices(messages, extractBotReactions, isInternalBotNoiseMessage);
    expect(mapped[0]).toEqual(["🎉"]);
    expect(mapped[2]).toEqual(["🥰"]);
  });
});
