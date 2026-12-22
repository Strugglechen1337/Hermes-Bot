import { beforeEach, describe, expect, it } from "vitest";
import { createHistoryWindow, areMessageListsEquivalent, clearChatCache, compactForCache, computeStableMessageKeys, loadCachedChat, saveCachedChat } from "./chatCache";

describe("chat cache", () => {
  beforeEach(() => localStorage.clear());

  it("keeps the newest finished messages, shortened, without reasoning or local previews", () => {
    const msgs = Array.from({ length: 40 }, (_, i) => ({ role: "user" as const, content: `m${i}` }));
    msgs.push({ role: "assistant", content: "x".repeat(5000), streaming: false, reasoning: "geheim", attachments: [{ name: "a", isImage: true, previewUrl: "blob:abc" }] } as never);
    msgs.push({ role: "assistant", content: "tippt…", streaming: true } as never);
    const out = compactForCache(msgs);
    expect(out).toHaveLength(30);
    expect(out[0].content).toBe("m11");
    const last = out[out.length - 1];
    expect(last.content.length).toBe(4001);
    expect(last.reasoning).toBeUndefined();
    expect(last.attachments?.[0].previewUrl).toBeUndefined();
  });

  it("stores per bot and is emptied on logout", () => {
    saveCachedChat("emma", "s1", "Bot Chat", [{ role: "user", content: "Hallo" }]);
    saveCachedChat("mia", "s2", "Bot Chat", [{ role: "assistant", content: "Hi" }]);
    expect(loadCachedChat("emma")?.sessionId).toBe("s1");
    expect(loadCachedChat("mia")?.messages[0].content).toBe("Hi");
    expect(loadCachedChat("nobody")).toBeNull();
    clearChatCache();
    expect(loadCachedChat("emma")).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it("keeps at most 12 bots, dropping the oldest", () => {
    for (let i = 0; i < 14; i++) saveCachedChat(`bot${i}`, "s", "t", [{ role: "user", content: "x" }], 1000 + i);
    expect(loadCachedChat("bot0")).toBeNull();
    expect(loadCachedChat("bot1")).toBeNull();
    expect(loadCachedChat("bot13")).not.toBeNull();
  });

  it("detects equivalent message lists to avoid redundant re-renders on history load", () => {
    const a = [
      { role: "user" as const, content: "Hi" },
      { role: "assistant" as const, content: "Hallo!" },
    ];
    const b = [
      { role: "user" as const, content: "Hi", timestamp: 1234 },
      { role: "assistant" as const, content: "Hallo!", streaming: false },
    ];
    expect(areMessageListsEquivalent(a, b)).toBe(true);
    expect(areMessageListsEquivalent(a, [...b, { role: "user", content: "Neu" }])).toBe(false);
    expect(areMessageListsEquivalent(a, [b[0], { role: "assistant", content: "Anders" }])).toBe(false);
    expect(areMessageListsEquivalent(a, [b[0], { role: "assistant", content: "Hallo!", streaming: true }])).toBe(false);
  });

  it("keeps React message keys stable across WS m-i, REST row_id, and prepended older history", () => {
    const cached = [
      { id: "m-0", role: "user" as const, content: "Ok" },
      { id: "m-1", role: "assistant" as const, content: "Alles klar!" },
    ];
    const hydrated = [
      { id: 92001, role: "user" as const, content: "Ok" },
      { id: 92002, role: "assistant" as const, content: "Frühere Antwort" },
      { id: 92679, role: "user" as const, content: "Ok" },
      { id: 92680, role: "assistant" as const, content: "Alles klar!" },
    ];
    const kCached = computeStableMessageKeys(cached);
    const kHydrated = computeStableMessageKeys(hydrated);
    // The two newest messages keep the exact same keys even after older messages are prepended and IDs change
    expect(kHydrated[2]).toBe(kCached[0]);
    expect(kHydrated[3]).toBe(kCached[1]);
    expect(new Set(kHydrated).size).toBe(4);
  });

  it("preserves trailing POCKET_PAGE cards and handoff keys across cache truncation", () => {
    const longMsg = `${"a".repeat(4500)}\n[POCKET_PAGE: brief-1 | Morgenbriefing | Kurz]`;
    const cached = compactForCache([
      { role: "assistant", content: "", handoffs: [{ targets: ["lea-news"], message: "Bitte News" }] },
      { role: "assistant", content: longMsg },
    ]);
    expect(cached[1].content).toContain("[POCKET_PAGE: brief-1 | Morgenbriefing | Kurz]");
    const k1 = computeStableMessageKeys(cached);
    const k2 = computeStableMessageKeys([
      { id: 2232, role: "assistant", content: "", handoffs: [{ targets: ["lea-news"], message: "Bitte News" }] },
      { id: 2239, role: "assistant", content: longMsg },
    ]);
    expect(k2).toEqual(k1);
  });
});

it("keeps the original history indices when streaming, prepending and hiding silent replies", () => {
  const select = createHistoryWindow();
  const first = { role: "user" as const, content: "Eins" };
  const last = { role: "assistant" as const, content: "[SILENT]", streaming: true };
  const rows = [first, {role: "tool" as const, content: "hidden"}, last];
  expect(select(rows, 1)).toEqual({ renderFrom: 2, hiddenOlderCount: 1 });
  const done = [first, rows[1], {...last, streaming: false}];
  expect(select(done, 1)).toEqual({ renderFrom: 0, hiddenOlderCount: 0 });
  const older = [{...first, content:"Alt"}, ...done];
  expect(select(older, 1)).toEqual({ renderFrom: 1, hiddenOlderCount: 1 });
  expect(select(older, 30)).toEqual({ renderFrom: 0, hiddenOlderCount: 0 });
});

it("caches the last 30 visible rows in chronological order across silent gaps", () => {
  const rows = Array.from({length: 100}, (_, i) => ({
    role: "assistant" as const, content: i % 2 ? "[SILENT]" : String(i),
  }));
  const compact = compactForCache(rows);
  expect(compact).toHaveLength(30);
  expect(compact[0].content).toBe("40");
  expect(compact[29].content).toBe("98");
});

describe("hand-off status changes re-render (v4.53.0)", () => {
  it("is not equivalent when an outcome or a call target changes with the same count", () => {
    const base = { role: "assistant" as const, content: "", handoffs: [{ targets: ["nina"], message: "A", callId: "c1" }] };
    expect(areMessageListsEquivalent([base], [{ ...base }])).toBe(true);
    expect(areMessageListsEquivalent([base], [{ ...base, handoffs: [{ targets: ["mia"], message: "A", callId: "c1" }] }])).toBe(false);
    const row = { role: "tool" as const, content: "" };
    expect(
      areMessageListsEquivalent([row], [{ ...row, delivery_outcomes: [{ deliveryId: "d1", status: "settled", replied: true }] }])
    ).toBe(false);
  });
});

describe("v4.53.1 hand-off status survives the cache", () => {
  it("keeps status rows as ids only and resolves the same status after a reload", async () => {
    const { normalizeMessages } = await import("./hermesApi");
    const { resolveHandoffStatuses } = await import("./handoffStatus");
    const rows = normalizeMessages([
      { id: 1, role: "user", content: "Frag Nina" },
      { id: 2, role: "assistant", content: "", tool_calls: [{ id: "c1", function: { name: "message_agent", arguments: '{"target":"@nina","message":"Hallo"}' } }] },
      { id: 3, role: "tool", tool_name: "message_agent", tool_call_id: "c1", content: '{"status":"queued","delivery_id":"d1","to":"@nina","detail":"lang"}' },
      { id: 4, role: "user", display_kind: "process_complete", content: '[IMPORTANT: Background process p1 completed normally] {"outcome": "@nina answered.", "reply": "privat", "status": "settled", "delivery_id": "d1"}' },
    ]);
    const cached = compactForCache(rows);
    expect(JSON.stringify(cached)).not.toContain("privat");
    expect(JSON.stringify(cached)).not.toContain("lang");
    expect(cached.filter((m) => m.role === "tool")).toHaveLength(2);
    expect(resolveHandoffStatuses(cached).get("1:0")?.targets.nina).toBe("answered");
  });
});

describe("saved ids after a reply", () => {
  it("takes over the database id although the text is the same", () => {
    const shown = [{ id: "stream-1", role: "assistant" as const, content: "Hallo" }];
    const saved = [{ id: 7, row_id: 7, role: "assistant" as const, content: "Hallo" }];
    expect(areMessageListsEquivalent(shown, saved)).toBe(false);
    expect(areMessageListsEquivalent(saved, [{ ...saved[0] }])).toBe(true);
  });
});
