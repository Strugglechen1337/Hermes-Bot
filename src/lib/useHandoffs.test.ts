import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HermesChatMessage, HermesProfile } from "../../shared/types";
import type { LiveDelivery } from "./botDeliveries";
import type { WsConnectionState } from "./hermesWs";
import { HANDOFF_POLL_MS, HANDOFF_STALE_MS, useHandoffs } from "./useHandoffs";

/** Lets lookups that settle right after a synchronous render (link previews, push status) land inside act(). */
async function settle() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
}

const fetchLiveDeliveries = vi.fn<(profile: string) => Promise<Map<string, LiveDelivery>>>();
const fetchBotActivity = vi.fn<(names: string[]) => Promise<Record<string, { working: boolean; lastMs: number }>>>();

vi.mock("./botDeliveries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./botDeliveries")>()),
  fetchLiveDeliveries: (profile: string) => fetchLiveDeliveries(profile),
}));
vi.mock("./hermesApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./hermesApi")>()),
  fetchBotActivity: (names: string[]) => fetchBotActivity(names),
}));

const profiles = [
  { name: "hermes", display_name: "Hermes" },
  { name: "nina", display_name: "Nina" },
  { name: "mia", display_name: "Mia" },
  { name: "geheim", display_name: "Geheim", ui_meta: { "hermes-pocket": { private: true } } },
] as unknown as HermesProfile[];

const rows = (list: Partial<LiveDelivery>[]) =>
  new Map(list.map((r) => [r.deliveryId!, { state: "queued", ...r } as LiveDelivery]));

interface Props {
  messages: HermesChatMessage[];
  wsState: WsConnectionState;
  activeSessionId: string | null;
  isPrivateBot: boolean;
}
const base: Props = { messages: [{ role: "user", content: "Frag Nina" }], wsState: "connected", activeSessionId: "s1", isPrivateBot: false };

function setup(initial: Partial<Props> = {}) {
  return renderHook((p: Props) => useHandoffs({ ...p, profileName: "hermes", allProfiles: profiles }), {
    initialProps: { ...base, ...initial },
  });
}

/** What the WebSocket would send for one `message_agent` call and its ack. */
function sendCall(hook: ReturnType<typeof setup>, callId: string, target: string, message: string, deliveryId?: string) {
  act(() => {
    hook.result.current.onToolEvent("tool.start", {
      name: "message_agent",
      tool_call_id: callId,
      args: { target: `@${target}`, message },
    });
  });
  if (deliveryId) {
    act(() => {
      hook.result.current.onToolEvent("tool.complete", {
        name: "message_agent",
        tool_call_id: callId,
        is_error: false,
        result: JSON.stringify({ status: "queued", delivery_id: deliveryId, to: `@${target}` }),
      });
    });
  }
}

const flush = () => act(async () => {
  await vi.advanceTimersByTimeAsync(0);
});
const poll = () => act(async () => {
  await vi.advanceTimersByTimeAsync(HANDOFF_POLL_MS);
});

beforeEach(() => {
  vi.useFakeTimers();
  fetchLiveDeliveries.mockReset().mockResolvedValue(new Map());
  fetchBotActivity.mockReset().mockResolvedValue({});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useHandoffs with a simulated WebSocket", () => {
  it("follows one request from the live call to Hermes' list, the stored history and the outcome", async () => {
    fetchLiveDeliveries.mockResolvedValue(rows([{ deliveryId: "d1", state: "working" }]));
    const hook = setup();
    sendCall(hook, "c1", "nina", "Preis?", "d1");
    await flush();
    expect(fetchLiveDeliveries).toHaveBeenCalledWith("hermes");
    expect(hook.result.current.liveCards).toHaveLength(1);
    expect(hook.result.current.liveCards[0].status.reasons).toEqual({ nina: "working" });

    // The stored history now has the call and its ack: the live card goes, the stored one keeps the live state.
    const stored: HermesChatMessage[] = [
      ...base.messages,
      { role: "assistant", content: "", handoffs: [{ targets: ["nina"], message: "Preis?", callId: "c1" }] },
      { role: "tool", content: "", tool_call_id: "c1", delivery_ack: { entries: [{ to: "nina", deliveryId: "d1", failed: false }], failed: false } },
    ];
    hook.rerender({ ...base, messages: stored });
    await flush();
    expect(hook.result.current.liveCards).toHaveLength(0);
    expect(hook.result.current.cardFor(1, 0)).toMatchObject({ live: true, stale: false, status: { reasons: { nina: "working" } } });

    // The outcome arrives: answered, and nothing is polled any more.
    hook.rerender({ ...base, messages: [...stored, { role: "tool", content: "", delivery_outcomes: [{ deliveryId: "d1", status: "settled", replied: true }] }] });
    await flush();
    expect(hook.result.current.cardFor(1, 0).status?.targets.nina).toBe("answered");
    const calls = fetchLiveDeliveries.mock.calls.length;
    await poll();
    await poll();
    expect(fetchLiveDeliveries.mock.calls.length).toBe(calls);
  });

  it("keeps two identical requests to different bots apart", async () => {
    fetchLiveDeliveries.mockResolvedValue(rows([{ deliveryId: "d2", state: "waiting_on_you", waitingOn: "approval" }]));
    const hook = setup();
    sendCall(hook, "c1", "nina", "Preis?", "d1");
    sendCall(hook, "c2", "mia", "Preis?", "d2");
    await flush();
    const cards = hook.result.current.liveCards;
    expect(cards.map((c) => c.handoff.targets[0])).toEqual(["nina", "mia"]);
    expect(cards[0].status.reasons).toBeUndefined();
    expect(cards[1].status.reasons).toEqual({ mia: "waiting_approval" });
  });

  it("merges repeated start/progress events and swaps order safely (result before start)", async () => {
    const hook = setup();
    act(() => {
      hook.result.current.onToolEvent("tool.complete", {
        name: "message_agent",
        tool_call_id: "c9",
        result: '{"status":"queued","delivery_id":"d9"}',
      });
    });
    sendCall(hook, "c1", "nina", "A");
    act(() => {
      hook.result.current.onToolEvent("tool.progress", { name: "message_agent", tool_call_id: "c1", args: { target: "@nina", message: "A" } });
    });
    expect(hook.result.current.liveCards).toHaveLength(1);
    expect(hook.result.current.liveCards[0].status.deliveries).toBeUndefined();
  });

  it("drops live hints on a lost connection, a session switch and a new round, and stops polling while offline", async () => {
    fetchLiveDeliveries.mockResolvedValue(rows([{ deliveryId: "d1", state: "working" }]));
    const hook = setup();
    sendCall(hook, "c1", "nina", "A", "d1");
    await flush();
    hook.rerender({ ...base, wsState: "reconnecting" as WsConnectionState });
    await flush();
    expect(hook.result.current.liveCards).toHaveLength(0);
    const calls = fetchLiveDeliveries.mock.calls.length;
    await poll();
    expect(fetchLiveDeliveries.mock.calls.length).toBe(calls);

    hook.rerender({ ...base });
    sendCall(hook, "c2", "nina", "B", "d2");
    expect(hook.result.current.liveCards).toHaveLength(1);
    hook.rerender({ ...base, activeSessionId: "s2" });
    await flush();
    expect(hook.result.current.liveCards).toHaveLength(0);

    sendCall(hook, "c3", "nina", "C", "d3");
    hook.rerender({ ...base, activeSessionId: "s2", messages: [...base.messages, { role: "user", content: "Neue Frage" }] });
    await flush();
    expect(hook.result.current.liveCards).toHaveLength(0);
  });

  it("does not count a background-process notice as a new round", async () => {
    const hook = setup();
    sendCall(hook, "c1", "nina", "A", "d1");
    hook.rerender({ ...base, messages: [...base.messages, { role: "user", content: "[IMPORTANT: 2 background process results arrived while busy]" }] });
    await flush();
    expect(hook.result.current.liveCards).toHaveLength(1);
  });

  it("falls back to profile activity on an older gateway and after three failed reads", async () => {
    fetchLiveDeliveries.mockRejectedValue(new Error("unknown method: bot_delivery.list — not available on this Hermes backend"));
    fetchBotActivity.mockResolvedValue({ nina: { working: true, lastMs: 1 } });
    const hook = setup();
    sendCall(hook, "c1", "nina", "A", "d1");
    await flush();
    await flush();
    expect(fetchBotActivity).toHaveBeenCalledWith(["nina"]);
    expect(hook.result.current.activity).toEqual({ nina: { working: true, lastMs: 1 } });

    hook.unmount();

    // Other failures: two more reads are tried first, then the activity hint takes over.
    fetchLiveDeliveries.mockReset().mockRejectedValue(new Error("storage_unavailable: OSError"));
    const other = setup({ activeSessionId: "s7" });
    sendCall(other, "c1", "nina", "A", "d1");
    await flush();
    fetchBotActivity.mockClear(); // the short window between call and ack (no id yet) may ask once
    await poll();
    expect(fetchLiveDeliveries).toHaveBeenCalledTimes(2);
    expect(fetchBotActivity).not.toHaveBeenCalled();
    await poll();
    await flush();
    expect(fetchLiveDeliveries).toHaveBeenCalledTimes(3);
    expect(fetchBotActivity).toHaveBeenCalledWith(["nina"]);
    expect(other.result.current.liveCards[0].status.reasons).toBeUndefined();
  });

  it("asks nothing for private chats and never polls activity for private targets", async () => {
    const priv = setup({ isPrivateBot: true });
    sendCall(priv, "c1", "nina", "A", "d1");
    await flush();
    await poll();
    expect(fetchLiveDeliveries).not.toHaveBeenCalled();
    expect(fetchBotActivity).not.toHaveBeenCalled();
    priv.unmount();

    fetchLiveDeliveries.mockRejectedValue(new Error("unknown method: bot_delivery.list"));
    const hook = setup({ activeSessionId: "s3" });
    sendCall(hook, "c2", "geheim", "B", "d2");
    await flush();
    await poll();
    expect(fetchBotActivity).not.toHaveBeenCalled();
  });

  it("marks open requests of an old earlier round as stale, never the current one", async () => {
    const old = Date.now() - HANDOFF_STALE_MS - 1000;
    const messages: HermesChatMessage[] = [
      { role: "user", content: "alt" },
      { role: "assistant", content: "", timestamp: old, handoffs: [{ targets: ["nina"], message: "A", callId: "c1" }] },
      { role: "user", content: "neu" },
      { role: "assistant", content: "", timestamp: old, handoffs: [{ targets: ["mia"], message: "B", callId: "c2" }] },
    ];
    const hook = setup({ messages });
    expect(hook.result.current.cardFor(1, 0)).toMatchObject({ live: false, stale: true });
    expect(hook.result.current.cardFor(3, 0)).toMatchObject({ live: true, stale: false });
    await settle();
  });
});
