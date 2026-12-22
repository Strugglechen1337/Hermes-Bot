import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HermesProfile } from "../../shared/types";

/** A fake gateway: tests decide how each send is answered and push the bot's events in. */
const ws = vi.hoisted(() => {
  type Ev = { type: string; payload: Record<string, unknown>; sessionId?: string; admissionId?: string };
  const listeners = new Set<(ev: Ev) => void>();
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const answers = new Map<string, (params: Record<string, unknown>) => unknown>();
  return {
    calls,
    answers,
    reset: () => {
      listeners.clear();
      calls.length = 0;
      answers.clear();
    },
    of: (method: string) => calls.filter((c) => c.method === method).map((c) => c.params),
    emit: (type: string, payload: Record<string, unknown>, admissionId?: string) => {
      for (const l of [...listeners]) l({ type, payload, sessionId: "s1", admissionId });
    },
    client: {
      onEvent: (l: (ev: Ev) => void) => {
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
      catchUp: vi.fn(async () => true),
      eventsSince: async () => ({ events: [], snapshot_required: true }),
      call: async (method: string, params: Record<string, unknown> = {}) => {
        calls.push({ method, params });
        const answer = answers.get(method);
        if (answer) return answer(params);
        if (method === "session.resume") return { session_id: "s1", running: false, execution_generation: 4 };
        if (method === "prompt.submit") return { admission_id: `adm-${String(params.text)}`, status: "started" };
        return {};
      },
    },
  };
});

vi.mock("../lib/hermesWs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/hermesWs")>()),
  hermesWs: ws.client,
}));

import { UnconfirmedSubmission } from "../lib/hermesWs";
import { DirectChatView } from "./DirectChatView";

const profiles = [{ name: "hermes", display_name: "Hermes" }] as unknown as HermesProfile[];
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const until = (check: () => void) => waitFor(check, { timeout: 8000 });
/** The stored chat is on screen and the gateway connection is attached. */
const opened = () => until(() => {
  expect(bubbles()).toContain("Alt");
  expect(ws.of("session.resume")).toHaveLength(1);
  expect(screen.queryByText(/wird geladen/i)).toBeNull();
});
const settle = (ms = 80) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const view = (wsState: "connected" | "disconnected") => (
  <DirectChatView
    profile={profiles[0]} allProfiles={profiles} initialSessionId="s1" avatarUrl={null} wsState={wsState}
    onBack={() => {}} onOpenBotSettings={() => {}} onRefreshProfiles={() => {}}
  />
);
const send = async (text: string) => {
  fireEvent.change(document.querySelector("textarea.composer-input")!, { target: { value: text } });
  fireEvent.click(screen.getByLabelText("Nachricht senden"));
  await until(() => expect(document.body).toHaveTextContent(text));
};
const bubbles = () => [...document.querySelectorAll(".msg-row .msg-bubble")].map((b) => b.textContent?.trim() ?? "");

beforeEach(() => {
  ws.reset();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/messages")) return json({ messages: [{ id: 1, role: "user", content: "Alt", timestamp: 1_700_000_000 }] });
    if (url.includes("/sessions")) return json({ sessions: [{ id: "s1", title: "Bot Chat", message_count: 1 }] });
    return json({});
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("sending like a messenger", () => {
  it("answers each of two quick messages below its own question", async () => {
    render(view("connected"));
    await opened();
    await settle();
    await send("Eins");
    await until(() => expect(screen.getByText(/· Gesendet/)).toBeInTheDocument());
    act(() => ws.emit("message.start", {}, "adm-Eins"));
    act(() => ws.emit("message.delta", { text: "Ant" }, "adm-Eins"));
    await settle(50);
    ws.answers.set("prompt.submit", () => ({ admission_id: "adm-Zwei", status: "queued" }));
    await send("Zwei");
    await until(() => expect(screen.getByText(/Kommt als Nächstes dran/)).toBeInTheDocument());
    act(() => ws.emit("message.delta", { text: "wort eins" }, "adm-Eins"));
    act(() => ws.emit("message.complete", { text: "Antwort eins" }, "adm-Eins"));
    act(() => ws.emit("message.start", {}, "adm-Zwei"));
    act(() => ws.emit("message.complete", { text: "Antwort zwei" }, "adm-Zwei"));
    await until(() => expect(bubbles()).toEqual(["Alt", "Eins", "Antwort eins", "Zwei", "Antwort zwei"]));
  });

  it("repeats a send whose confirmation got lost under the same id and shows it only once", async () => {
    render(view("connected"));
    await opened();
    await settle();
    let first = true;
    ws.answers.set("prompt.submit", () => {
      if (!first) return { admission_id: "adm", status: "started" };
      first = false;
      throw new UnconfirmedSubmission("prompt.submit");
    });
    await send("Wichtig");
    expect(bubbles()).toEqual(["Alt", "Wichtig"]);
    expect(screen.getByText(/Wird gesendet/)).toBeInTheDocument();
    await until(() => expect(ws.of("prompt.submit")).toHaveLength(2));
    const sent = ws.of("prompt.submit");
    expect(sent[1]).toEqual(sent[0]);
    expect(bubbles()).toEqual(["Alt", "Wichtig"]);
    await until(() => expect(screen.queryByText(/Wird gesendet/)).toBeNull());
  });

  it("takes a message offline and sends it once the connection is back", async () => {
    const { rerender } = render(view("connected"));
    await opened();
    await settle();
    rerender(view("disconnected"));
    await send("Unterwegs");
    expect(screen.getByText("Unterwegs")).toBeInTheDocument();
    expect(screen.getByText(/sobald du online bist/)).toBeInTheDocument();
    expect(ws.of("prompt.submit")).toHaveLength(0);
    rerender(view("connected"));
    await until(() => expect(ws.of("prompt.submit").map((p) => p.text)).toEqual(["Unterwegs"]));
    expect(ws.client.catchUp).toHaveBeenCalled();
    expect(bubbles()).toEqual(["Alt", "Unterwegs"]);
  });

  it("does not hammer the server when the stored chat cannot be loaded, and catches up by itself", async () => {
    let broken = true;
    let asked = 0;
    const working = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (!String(input).includes("/messages")) return working(input);
      asked++;
      return broken ? new Response("{}", { status: 500 }) : working(input);
    }));
    render(view("connected"));
    await until(() => expect(screen.getByText(/Verlauf lässt sich gerade nicht laden/)).toBeInTheDocument());
    await settle(600);
    expect(asked).toBeLessThanOrEqual(2);
    expect(ws.of("session.resume")).toHaveLength(1);
    broken = false;
    await until(() => expect(bubbles()).toEqual(["Alt"]));
    expect(screen.queryByText(/Verlauf lässt sich gerade nicht laden/)).toBeNull();
  }, 12_000);

  it("fetches a chat that failed to load even while the bot is still writing", async () => {
    let broken = true;
    const working = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
      broken && String(input).includes("/messages") ? new Response("{}", { status: 500 }) : working(input)
    ));
    ws.answers.set("session.resume", () => ({
      session_id: "s1", running: true, execution_generation: 4, inflight: { assistant: "Schon geschrieben", streaming: true },
    }));
    render(view("connected"));
    await until(() => expect(screen.getByText(/Verlauf lässt sich gerade nicht laden/)).toBeInTheDocument());
    expect(bubbles()).toEqual(["Schon geschrieben"]);
    act(() => ws.emit("message.delta", { text: " und weiter" }));
    broken = false;
    act(() => void window.dispatchEvent(new Event("hp:chat-sync"))); // what the regular check does every few seconds
    await waitFor(() => expect(bubbles()).toEqual(["Alt", "Schon geschrieben und weiter"]), { timeout: 1500 });
    expect(screen.queryByText(/Verlauf lässt sich gerade nicht laden/)).toBeNull();
    act(() => ws.emit("message.complete", { text: "Schon geschrieben und weiter bis zum Ende" }));
    await until(() => expect(bubbles()).toEqual(["Alt", "Schon geschrieben und weiter bis zum Ende"]));
  });

  it("waits before it tries again when Hermes refuses to open the chat", async () => {
    ws.answers.set("session.resume", () => { throw new Error("runtime_retired"); });
    render(view("connected"));
    await until(() => expect(bubbles()).toEqual(["Alt"]));
    await settle(600);
    expect(ws.of("session.resume")).toHaveLength(1);
  });

  it("stops the answer that is running now, even if the chat knew an older turn", async () => {
    render(view("connected"));
    await opened();
    await settle();
    await send("Lang");
    act(() => ws.emit("message.start", {}, "adm-Lang"));
    await until(() => expect(screen.getByText(/· Gesendet/)).toBeInTheDocument());
    ws.answers.set("session.resume", () => ({ session_id: "s1", running: true, execution_generation: 9 }));
    ws.answers.set("session.interrupt", (p) => {
      if (p.execution_generation !== 9) throw new Error("stale_generation");
      return {};
    });
    // One line says what the bot does, and there is one stop button: also while the next message is being typed.
    expect(screen.getAllByText(/schreibt…/)).toHaveLength(1);
    expect(screen.getAllByLabelText("Antwort stoppen")).toHaveLength(1);
    fireEvent.change(document.querySelector("textarea.composer-input")!, { target: { value: "Und noch" } });
    expect(screen.getAllByLabelText("Antwort stoppen")).toHaveLength(1);
    expect(screen.getByLabelText("Nachricht senden")).toBeEnabled();
    fireEvent.click(screen.getByLabelText("Antwort stoppen"));
    await until(() => expect(screen.queryAllByLabelText("Antwort stoppen")).toHaveLength(0));
    expect(ws.of("session.interrupt").map((p) => p.execution_generation)).toEqual([4, 9]);
  });
});
