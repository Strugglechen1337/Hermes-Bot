import React from "react";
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
import { takeResumePoint, watchResumePoint } from "../lib/resumePoint";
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
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("a bot that is working while the phone is locked", () => {
  const working = () => {
    ws.answers.set("session.resume", () => ({ session_id: "s1", running: true, execution_generation: 4, replay_epoch: "e1", last_sequence: 9 }));
    const tool = (type: string, name: string) => ({ type, execution_generation: 4, payload: { name, tool_name: name } });
    vi.spyOn(ws.client, "eventsSince").mockResolvedValue({
      events: [
        { type: "message.start", execution_generation: 4, payload: {} },
        tool("tool.start", "read_file"), tool("tool.complete", "read_file"), tool("tool.start", "image_generate"),
      ],
      snapshot_required: false, replay_epoch: "e1", last_sequence: 9,
    } as never);
  };
  const status = () => document.querySelector(".composer-live-text")?.textContent;
  const hide = () => {
    const seen = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    seen.mockRestore();
    return takeResumePoint();
  };

  it("shows what it is doing right now when the chat opens again, and is found again after a restart", async () => {
    const stop = watchResumePoint();
    working();
    render(view("connected"));
    await until(() => expect(status()).toBe("Hermes erstellt ein Bild… · Schritt 2"));
    expect(hide()).toMatchObject({ bot: "hermes" });
    act(() => ws.emit("message.complete", { text: "Fertig." }));
    await until(() => expect(status()).toBeUndefined());
    expect(hide()).toBeNull();
    // The next question does not start with the step number of the last answer.
    await send("Und jetzt?");
    await until(() => expect(status()).toBe("Hermes schreibt…"));
    stop();
  });

  it.each([["all steps", 0], ["only the last ones", 4]])("shows every part of the answer once when Hermes still knows %s", async (_, from) => {
    const rows = [["user", "Alt"], ["assistant", "Ich schaue nach."]].map(([role, content], i) => ({ id: i + 1, role, content, timestamp: 1_700_000_000 + i }));
    const stored = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => (String(input).includes("/messages") ? json({ messages: rows }) : stored(input, init)));
    ws.answers.set("session.resume", () => ({
      session_id: "s1", running: true, execution_generation: 4, replay_epoch: "e1", last_sequence: 9,
      // Hermes hands over the text of the whole turn in one piece.
      inflight: { user: "Alt", assistant: "Ich schaue nach.Dein Termin ist", streaming: true },
    }));
    const ev = (type: string, payload: Record<string, unknown> = {}) => ({ type, execution_generation: 4, payload });
    vi.spyOn(ws.client, "eventsSince").mockResolvedValue({
      events: [
        ev("message.start"), ev("message.delta", { text: "Ich schaue nach." }), ev("message.interim", { text: "Ich schaue nach." }),
        ev("tool.start", { name: "calendar" }), ev("tool.complete", { name: "calendar" }), ev("message.delta", { text: "Dein Termin ist" }),
      ].slice(from),
      snapshot_required: false, replay_epoch: "e1", last_sequence: 9,
    } as never);
    render(view("connected"));
    await until(() => expect(bubbles()).toEqual(["Alt", "Ich schaue nach.", "Dein Termin ist"]));
    expect(status()).toBe(from ? "Hermes schreibt…" : "Hermes schreibt… · Schritt 1");
    act(() => ws.emit("message.delta", { text: " morgen." }));
    await until(() => expect(bubbles()).toEqual(["Alt", "Ich schaue nach.", "Dein Termin ist morgen."]));
  });

  it("still takes the summary into the new chat when the time for it ran out meanwhile", async () => {
    const rows = ["Alt", "Eins", "Zwei", "Drei", "Vier"].map((content, i) => ({ id: i + 1, role: i % 2 ? "assistant" : "user", content, timestamp: 1_700_000_000 + i }));
    const stored = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => (String(input).includes("/messages") ? json({ messages: rows }) : stored(input, init)));
    const timers = vi.spyOn(window, "setTimeout");
    render(view("connected"));
    await until(() => expect(bubbles()).toContain("Vier"));
    await until(() => expect(ws.of("session.resume")).toHaveLength(1));
    fireEvent.click(screen.getByLabelText("Chat-Optionen"));
    fireEvent.click(await screen.findByText("Neu mit Übergabe"));
    await until(() => expect(ws.of("prompt.submit")).toHaveLength(1));
    // Unlocked: the first wait is over at once, the answer only has to be fetched.
    act(() => (timers.mock.calls.find(([, ms]) => ms === 160_000)![0] as () => void)());
    act(() => ws.emit("message.complete", { text: "- Offen: Zahnarzt anrufen" }));
    await until(() => expect(ws.of("prompt.submit")).toHaveLength(2));
    expect(ws.of("prompt.submit")[1].text).toContain("- Offen: Zahnarzt anrufen");
  });

  it("never notes a private bot", async () => {
    const stop = watchResumePoint();
    working();
    render(React.cloneElement(view("connected"), { isPrivateBot: true }));
    await until(() => expect(status()).toBe("Hermes erstellt ein Bild… · Schritt 2"));
    expect(hide()).toBeNull();
    stop();
  });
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

describe("a login the bot asked for while the chat was closed", () => {
  const ASK = "Mir fehlt noch die PIN.\n[SECRET_REQUEST: COCKPIT_PIN | PIN für das Cockpit]";
  const saved: unknown[] = [];
  const stored = (ask = ASK, at = Date.now() / 1000 - 60) => {
    saved.length = 0;
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/pocket/secret")) {
        saved.push(JSON.parse(String(init?.body)));
        return json({ ok: true, key: "COCKPIT_PIN", sharedWith: ["default"], shareFailed: [] });
      }
      if (url.includes("/messages")) {
        return json({ messages: [["user", "Alt"], ["assistant", ask]].map(([role, content], i) => ({ id: i + 1, role, content, timestamp: at + i })) });
      }
      return base(input, init);
    });
  };
  const field = () => screen.queryByLabelText("PIN für das Cockpit");
  const answer = async () => {
    fireEvent.change(field()!, { target: { value: "0000" } });
    fireEvent.click(screen.getByRole("button", { name: "Sicher übergeben" }));
    await until(() => expect(field()).toBeNull());
  };

  it("is waiting when the chat opens, and the bot goes on after the answer", async () => {
    stored();
    render(view("connected"));
    await until(() => expect(field()).toBeTruthy());
    await until(() => expect(ws.of("session.resume")).toHaveLength(1));
    await answer();
    expect(saved).toEqual([{ profile: "hermes", key: "COCKPIT_PIN", value: "0000", shared: true }]);
    await until(() => expect(ws.of("prompt.submit")).toHaveLength(1));
    expect(String(ws.of("prompt.submit")[0].text)).toMatch(/^🔒 Gespeichert: `COCKPIT_PIN`/);
    expect(JSON.stringify(ws.calls)).not.toContain("0000");
    await settle();
    expect(field()).toBeNull();
  });

  it("tells the bot later when the connection is gone", async () => {
    stored();
    const { rerender } = render(view("connected"));
    await until(() => expect(field()).toBeTruthy());
    await until(() => expect(ws.of("session.resume")).toHaveLength(1));
    rerender(view("disconnected"));
    await answer();
    expect(ws.of("prompt.submit")).toHaveLength(0);
    rerender(view("connected"));
    await until(() => expect(ws.of("prompt.submit")).toHaveLength(1));
  });

  it("stays away once closed", async () => {
    stored();
    render(view("connected"));
    await until(() => expect(field()).toBeTruthy());
    fireEvent.click(document.querySelector(".secret-card .prompt-card-dismiss")!);
    window.dispatchEvent(new Event("hp:chat-sync-force"));
    await settle(300);
    expect(field()).toBeNull();
  });

  it("keeps the request to take over the browser until the user is done", async () => {
    stored("Hier ist ein Robotertest.\n[BROWSER_HELP: Bitte den Test lösen]");
    const card = () => screen.queryByText("Bitte den Test lösen");
    render(view("connected"));
    await until(() => expect(card()).toBeTruthy());
    await until(() => expect(ws.of("session.resume")).toHaveLength(1));
    expect(document.body.textContent).not.toContain("BROWSER_HELP");
    fireEvent.click(screen.getByRole("button", { name: "Ist schon erledigt" }));
    await until(() => expect(ws.of("prompt.submit")).toHaveLength(1));
    expect(String(ws.of("prompt.submit")[0].text)).toMatch(/^Ich bin im Browser fertig/);
    await settle();
    expect(card()).toBeNull();
  });

  it("does not bring back a question from weeks ago", async () => {
    stored("Hier ist ein Robotertest.\n[BROWSER_HELP: Bitte den Test lösen]", 1_700_000_000);
    render(view("connected"));
    await until(() => expect(screen.getByText(/Hier ist ein Robotertest/)).toBeTruthy());
    await settle();
    expect(screen.queryByText("Bitte den Test lösen")).toBeNull();
  });

  it("asks for an approval when the chat opens later and does not lose the answer offline", async () => {
    stored("Amazon fragt nach.\n[VERIFY_REQUEST: approve | Bitte in der App bestätigen]");
    const { rerender } = render(view("connected"));
    const card = () => screen.queryByText(/Bitte in der App bestätigen/);
    await until(() => expect(card()).toBeTruthy());
    await until(() => expect(ws.of("session.resume")).toHaveLength(1));
    rerender(view("disconnected"));
    fireEvent.click(document.querySelector<HTMLElement>(".prompt-card .btn.primary")!);
    await settle();
    expect(card()).toBeNull();
    expect(ws.of("prompt.submit")).toHaveLength(0);
    rerender(view("connected"));
    await until(() => expect(ws.of("prompt.submit")).toHaveLength(1));
  });

  it("shows the same question again when the bot asks it a second time", async () => {
    const HELP = "Robotertest.\n[BROWSER_HELP: Bitte den Test lösen]";
    const rows = [["user", "Alt"], ["assistant", HELP]];
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      String(input).includes("/messages")
        ? json({ messages: rows.map(([role, content], i) => ({ id: i + 1, role, content, timestamp: Date.now() / 1000 - 60 + i })) })
        : base(input, init)
    );
    const card = () => screen.queryByText("Bitte den Test lösen");
    const sync = () => window.dispatchEvent(new Event("hp:chat-sync-force"));
    render(view("connected"));
    await until(() => expect(card()).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Schließen" }));
    expect(card()).toBeNull();
    rows.push(["user", "Fertig"]);
    sync();
    await until(() => expect(screen.getByText("Fertig")).toBeTruthy());
    rows.push(["assistant", HELP]);
    sync();
    await until(() => expect(card()).toBeTruthy());
  });
});
