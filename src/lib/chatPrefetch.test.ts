import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearPrefetchedChats, consumePrefetchedChat, prefetchBotChat } from "./chatPrefetch";

describe("chatPrefetch", () => {
  beforeEach(() => {
    clearPrefetchedChats();
  });

  it("deduplicates concurrent prefetches and serves the prefetched messages to consumePrefetchedChat", async () => {
    const fetchId = vi.fn(async () => "local-123");
    const fetchMessages = vi.fn(async () => [{ id: 1, role: "assistant" as const, content: "Hallo" }]);

    const p1 = prefetchBotChat("clara-it", "Bot Chat", null, { fetchId, fetchMessages });
    const p2 = prefetchBotChat("clara-it", "Bot Chat", null, { fetchId, fetchMessages });
    expect(p1).toBe(p2);

    const consumed = consumePrefetchedChat("clara-it", "local-123");
    expect(consumed).not.toBeNull();
    const msgs = await consumed;
    expect(msgs).toHaveLength(1);
    expect(msgs?.[0].content).toBe("Hallo");
    expect(fetchId).toHaveBeenCalledTimes(1);
    expect(fetchMessages).toHaveBeenCalledTimes(1);
    // Consuming a second time returns null (single-use)
    expect(consumePrefetchedChat("clara-it", "local-123")).toBeNull();
  });

  it("ignores expired prefetch entries", async () => {
    let clock = 10_000;
    const fetchMessages = vi.fn(async () => [{ id: 1, role: "assistant" as const, content: "Alt" }]);
    await prefetchBotChat("mika", "Bot Chat", "local-mika", { fetchMessages, now: () => clock });
    expect(consumePrefetchedChat("mika", "local-mika", clock + 20_000)).toBeNull();
  });
});
