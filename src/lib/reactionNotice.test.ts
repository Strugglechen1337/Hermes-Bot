import { describe, expect, it } from "vitest";
import { buildReactionNotice, isReactionNotice } from "./reactionNotice";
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
});
