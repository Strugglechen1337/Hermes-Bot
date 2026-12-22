import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HermesProfile } from "../../shared/types";

/** A fake gateway: tests push events in and answer the RPCs the chat makes. */
const ws = vi.hoisted(() => {
  type Listener = (ev: { type: string; payload: Record<string, unknown>; sessionId?: string }) => void;
  const listeners = new Set<Listener>();
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  let deliveries: unknown[] = [];
  return {
    listeners,
    calls,
    setDeliveries: (d: unknown[]) => {
      deliveries = d;
    },
    reset: () => {
      listeners.clear();
      calls.length = 0;
      deliveries = [];
    },
    emit: (type: string, payload: Record<string, unknown>, sessionId = "s1") => {
      for (const l of [...listeners]) l({ type, payload, sessionId });
    },
    client: {
      onEvent: (l: Listener) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      onServerRequest: () => () => {},
      onStateChange: () => () => {},
      getState: () => "connected",
      connect: () => {},
      sendResponse: () => {},
      sendErrorResponse: () => {},
      noteCursor: () => {},
      redeliverRequests: () => {},
      catchUp: async () => false,
      eventsSince: async () => ({ events: [], snapshot_required: true }),
      call: async (method: string, params: Record<string, unknown> = {}) => {
        calls.push({ method, params });
        if (method === "session.resume") return { session_id: "s1", messages: [], running: true };
        if (method === "bot_delivery.list") return { sender: params.profile, deliveries };
        return {};
      },
    },
  };
});

vi.mock("../lib/hermesWs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/hermesWs")>()),
  hermesWs: ws.client,
}));

import { DirectChatView } from "./DirectChatView";

const profiles = [
  { name: "hermes", display_name: "Hermes" },
  { name: "nina", display_name: "Nina" },
] as unknown as HermesProfile[];

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  ws.reset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/messages")) return json({ messages: [{ role: "user", content: "Frag Nina nach dem Preis" }] });
      if (url.includes("/sessions")) return json({ sessions: [{ id: "s1", title: "Bot-Chat", message_count: 1 }] });
      return json({});
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function renderChat() {
  render(
    <DirectChatView
      profile={profiles[0]}
      allProfiles={profiles}
      initialSessionId="s1"
      avatarUrl={null}
      wsState="connected"
      onBack={() => {}}
      onOpenBotSettings={() => {}}
      onRefreshProfiles={() => {}}
    />
  );
  // Let the history load and the WebSocket subscription settle.
  await act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 20));
  });
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 20));
  });

describe("DirectChatView hand-offs with a simulated WebSocket", () => {
  it("shows a live hand-off card, adds Hermes' live state after the ack and ignores other sessions", async () => {
    ws.setDeliveries([{ delivery_id: "d1", target: "nina", state: "waiting_on_you", waiting_on: "approval" }]);
    await renderChat();
    expect(ws.listeners.size).toBeGreaterThan(0);

    // An event for another session never reaches this chat.
    act(() => ws.emit("tool.start", { name: "message_agent", tool_call_id: "x", args: { target: "@nina", message: "Fremd" } }, "s9"));
    await settle();
    expect(screen.queryByRole("group", { name: /Nina/ })).toBeNull();

    act(() =>
      ws.emit("tool.start", { name: "message_agent", tool_call_id: "c1", args: { target: "@nina", message: "Was kostet es?" } })
    );
    const card = await screen.findByRole("group", { name: /Nina/ });
    expect(within(card).getByText("Was kostet es?")).toBeInTheDocument();
    expect(ws.calls.some((c) => c.method === "bot_delivery.list")).toBe(false);

    act(() =>
      ws.emit("tool.complete", {
        name: "message_agent",
        tool_call_id: "c1",
        is_error: false,
        result: JSON.stringify({ status: "queued", delivery_id: "d1", to: "@nina" }),
      })
    );
    await settle();
    expect(ws.calls.find((c) => c.method === "bot_delivery.list")?.params).toEqual({ profile: "hermes" });
    expect(within(card).getByText(/wartet auf Freigabe/i)).toBeInTheDocument();
  });

  it("marks a failed hand-off and does not poll for it", async () => {
    await renderChat();
    act(() => ws.emit("tool.start", { name: "message_agent", tool_call_id: "c2", args: { target: "@nina", message: "Hallo" } }));
    act(() => ws.emit("tool.complete", { name: "message_agent", tool_call_id: "c2", is_error: true, result: "boom" }));
    await settle();
    const card = await screen.findByRole("group", { name: /Nina/ });
    expect(within(card).getAllByText(/Nicht beantwortet/i).length).toBeGreaterThan(0);
    expect(ws.calls.some((c) => c.method === "bot_delivery.list")).toBe(false);
  });

  it("streams an answer in batches without losing or reordering chunks", async () => {
    await renderChat();
    act(() => ws.emit("message.start", {}));
    act(() => {
      for (const c of ["Der ", "Preis ", "ist ", "42 €."]) ws.emit("message.delta", { text: c });
      // another event right after takes over the buffered text first
      ws.emit("status.update", { text: "prüft" });
      ws.emit("message.delta", { text: " Fertig" });
      ws.emit("message.delta", { text: "", ignored: true });
      ws.emit("message.delta", { text: "fremd" }, "s9");
    });
    expect(await screen.findByText(/Der Preis ist 42 €\. Fertig/)).toBeInTheDocument();
    expect(screen.queryByText(/fremd/)).toBeNull();
  });

  it("never shows a routine's raw result while the bot turns it into its message", async () => {
    const raw =
      '[Cronjob "Morgenbriefing" output — scheduled job, not the user. Review it.]\n\nRoher Zeitungstext\n\n[POCKET_PAGE: zeitung-1 | Zeitung | Heute]';
    let rows: unknown[] = [{ id: 1, role: "user", content: raw, timestamp: Date.now() / 1000 }];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/messages")) return json({ messages: rows });
        if (url.includes("/sessions")) return json({ sessions: [{ id: "s1", title: "Bot-Chat", message_count: 1 }] });
        return json({});
      })
    );
    await renderChat();
    expect(screen.queryByText(/Roher Zeitungstext/)).toBeNull();

    act(() => ws.emit("message.start", {}));
    act(() => ws.emit("message.delta", { text: "Dein Dienstag ☕️ [POCKET_PAGE: zeit" }));
    await settle();
    expect(screen.getByText(/Dein Dienstag/)).toBeInTheDocument();
    expect(screen.queryByText(/POCKET_PAGE/)).toBeNull();
    expect(screen.queryByText(/Roher Zeitungstext/)).toBeNull();

    // no answer for a long time: the result is not lost
    cleanup();
    localStorage.clear();
    rows = [{ id: 1, role: "user", content: raw, timestamp: Date.now() / 1000 - 600 }];
    await renderChat();
    expect(screen.getByText(/Roher Zeitungstext/)).toBeInTheDocument();
  });
});
