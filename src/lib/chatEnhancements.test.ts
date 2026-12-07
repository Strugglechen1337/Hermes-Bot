import { describe, expect, it } from "vitest";
import {
  isTransientNetworkError,
  matchesChatQuickFilter,
  togglePinnedMessageList,
  type PinnedChatMessage,
} from "./chatEnhancements";

describe("chatEnhancements", () => {
  it("toggles pinned messages cleanly and caps at 10 items", () => {
    let pins: PinnedChatMessage[] = [];
    pins = togglePinnedMessageList(pins, { msgKey: "k1", excerpt: "IP 192.168.1.1", author: "Clara" }, 100);
    expect(pins).toHaveLength(1);
    expect(pins[0].msgKey).toBe("k1");
    // Toggling again removes it
    pins = togglePinnedMessageList(pins, { msgKey: "k1", excerpt: "IP 192.168.1.1", author: "Clara" }, 200);
    expect(pins).toHaveLength(0);
    // Cap at 10
    for (let i = 0; i < 14; i++) {
      pins = togglePinnedMessageList(pins, { msgKey: `k${i}`, excerpt: `Item ${i}`, author: "Clara" }, i);
    }
    expect(pins).toHaveLength(10);
    expect(pins[0].msgKey).toBe("k4");
  });

  it("filters links, media, and pinned messages accurately", () => {
    const pinnedSet = new Set(["assistant:pinned#0"]);
    expect(matchesChatQuickFilter({ content: "Siehe https://example.com/docs" }, "links", pinnedSet, "a")).toBe(true);
    expect(matchesChatQuickFilter({ content: "Nur Text" }, "links", pinnedSet, "a")).toBe(false);
    expect(matchesChatQuickFilter({ content: "Hier MEDIA:/tmp/audio.mp3" }, "media", pinnedSet, "a")).toBe(true);
    expect(matchesChatQuickFilter({ content: "Foto", attachments: [{ name: "a.jpg", isImage: true }] }, "media", pinnedSet, "a")).toBe(true);
    expect(matchesChatQuickFilter({ content: "Nur Text" }, "media", pinnedSet, "a")).toBe(false);
    expect(matchesChatQuickFilter({ content: "Wichtig" }, "pinned", pinnedSet, "assistant:pinned#0")).toBe(true);
    expect(matchesChatQuickFilter({ content: "Normal" }, "pinned", pinnedSet, "assistant:other#0")).toBe(false);
  });

  it("identifies transient gateway/network send errors for offline queueing", () => {
    expect(isTransientNetworkError(new Error("Keine aktive Verbindung zum Hermes-Gateway."))).toBe(true);
    expect(isTransientNetworkError(new Error("Verbindung getrennt"))).toBe(true);
    expect(isTransientNetworkError(new Error("Zeitüberschreitung bei prompt.submit"))).toBe(true);
    expect(isTransientNetworkError(new Error("Invalid parameter"))).toBe(false);
  });
});
