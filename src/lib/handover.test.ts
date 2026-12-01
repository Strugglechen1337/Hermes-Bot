import { describe, expect, it } from "vitest";
import { cleanHandoverSummary, handoverMessage, shouldShowLongChatHint } from "./handover";

describe("chat handover", () => {
  it("carries only the summary into the new chat", () => {
    const summary = "- NAS-Update wartet auf Freigabe\n\n\n\n- Paket kommt Di.\n[SUMMARY: Erledigt: x]";
    expect(cleanHandoverSummary(summary)).toBe("- NAS-Update wartet auf Freigabe\n\n- Paket kommt Di.");
    const msg = handoverMessage(summary);
    expect(msg.startsWith("📋 Übergabe aus dem letzten Chat:")).toBe(true);
    expect(msg).toContain("- Paket kommt Di.");
    expect(msg).not.toContain("[SUMMARY");
  });

  it("caps very long summaries", () => {
    expect(cleanHandoverSummary("a".repeat(9000))).toHaveLength(4000);
  });
});

describe("shouldShowLongChatHint", () => {
  it("hides banner for normal bots when auto-handover is enabled and context is below emergency", () => {
    expect(
      shouldShowLongChatHint({
        isPrivateBot: false,
        autoHandoverEnabled: true,
        contextPercent: 75,
        loadedMessages: 500,
        storedEntries: 1200,
      })
    ).toBe(false);
  });

  it("shows banner for normal bots in a daytime context emergency (>= 85%)", () => {
    expect(
      shouldShowLongChatHint({
        isPrivateBot: false,
        autoHandoverEnabled: true,
        contextPercent: 85,
        loadedMessages: 120,
        storedEntries: 200,
      })
    ).toBe(true);
  });

  it("shows banner for private bots at standard thresholds even when auto-handover is enabled", () => {
    expect(
      shouldShowLongChatHint({
        isPrivateBot: true,
        autoHandoverEnabled: true,
        contextPercent: 70,
        loadedMessages: 50,
        storedEntries: 100,
      })
    ).toBe(true);
    expect(
      shouldShowLongChatHint({
        isPrivateBot: true,
        autoHandoverEnabled: true,
        contextPercent: 20,
        loadedMessages: 450,
        storedEntries: 450,
      })
    ).toBe(true);
    expect(
      shouldShowLongChatHint({
        isPrivateBot: true,
        autoHandoverEnabled: true,
        contextPercent: 20,
        loadedMessages: 100,
        storedEntries: 800,
      })
    ).toBe(true);
  });

  it("shows banner for normal bots at standard thresholds when auto-handover is disabled", () => {
    expect(
      shouldShowLongChatHint({
        isPrivateBot: false,
        autoHandoverEnabled: false,
        contextPercent: 70,
        loadedMessages: 50,
        storedEntries: null,
      })
    ).toBe(true);
    expect(
      shouldShowLongChatHint({
        isPrivateBot: false,
        autoHandoverEnabled: false,
        contextPercent: 10,
        loadedMessages: 40,
        storedEntries: 100,
      })
    ).toBe(false);
  });
});
