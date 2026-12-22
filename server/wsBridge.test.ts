import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import type { ServerConfig } from "./config.js";
import { attachHermesWsBridge, heldBridgeCount } from "./wsBridge.js";

function waitFor(cond: () => boolean, ms = 3000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (cond()) return resolve();
      if (Date.now() - start > ms) return reject(new Error("timeout waiting for condition"));
      setTimeout(tick, 10);
    };
    tick();
  });
}

describe("wsBridge hold while a Hermes request is unanswered", () => {
  let hermes: http.Server;
  let hermesWss: WebSocketServer;
  let bff: http.Server;
  let bffWss: WebSocketServer;
  let bffPort = 0;
  let upstreamSockets: WebSocket[] = [];
  let upstreamClosed = 0;
  let upstreamReceived: string[] = [];
  let signedOut = false;

  beforeEach(async () => {
    upstreamSockets = [];
    upstreamClosed = 0;
    upstreamReceived = [];
    signedOut = false;
    process.env.HERMES_POCKET_WS_HOLD_MS = "1500";

    hermes = http.createServer((req, res) => {
      if (req.method === "POST" && req.url === "/api/auth/ws-ticket") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ ticket: "t1" }));
        return;
      }
      res.statusCode = signedOut && req.url === "/api/auth/me" ? 401 : 404;
      res.end();
    });
    hermesWss = new WebSocketServer({ noServer: true });
    hermes.on("upgrade", (req, socket, head) => {
      hermesWss.handleUpgrade(req, socket, head, (ws) => {
        upstreamSockets.push(ws);
        ws.on("message", (d) => upstreamReceived.push(d.toString()));
        ws.on("close", () => {
          upstreamClosed += 1;
        });
      });
    });
    await new Promise<void>((r) => hermes.listen(0, "127.0.0.1", r));
    const hermesPort = (hermes.address() as AddressInfo).port;

    const config: ServerConfig = {
      hermesBaseUrl: `http://127.0.0.1:${hermesPort}`,
      host: "127.0.0.1",
      port: 0,
      cookieSecure: "false",
      staticDir: ".",
    };
    bffWss = new WebSocketServer({ noServer: true });
    bff = http.createServer();
    bff.on("upgrade", (req, socket, head) => attachHermesWsBridge(bffWss, req, socket, head, config));
    await new Promise<void>((r) => bff.listen(0, "127.0.0.1", r));
    bffPort = (bff.address() as AddressInfo).port;
  });

  afterEach(async () => {
    delete process.env.HERMES_POCKET_WS_HOLD_MS;
    for (const ws of upstreamSockets) ws.terminate();
    hermesWss.close();
    bffWss.close();
    await new Promise<void>((r) => hermes.close(() => r()));
    await new Promise<void>((r) => bff.close(() => r()));
  });

  function connectClient(): Promise<{ ws: WebSocket; messages: string[] }> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${bffPort}/api/ws`, { headers: { cookie: "sid=abc" } });
      const messages: string[] = [];
      ws.on("message", (d) => messages.push(d.toString()));
      ws.on("open", () => resolve({ ws, messages }));
      ws.on("error", reject);
    });
  }

  const request = JSON.stringify({ jsonrpc: "2.0", id: "r1", method: "vault.code", params: { site: "x" } });

  it("keeps Hermes connected and replays the open request when the same user reconnects", async () => {
    const first = await connectClient();
    await waitFor(() => upstreamSockets.length === 1);
    upstreamSockets[0].send(request);
    await waitFor(() => first.messages.length === 1);

    first.ws.close(1000, "client_closed");
    await waitFor(() => heldBridgeCount() === 1);
    await new Promise((r) => setTimeout(r, 200));
    expect(upstreamClosed).toBe(0);

    const second = await connectClient();
    await waitFor(() => second.messages.length === 1);
    expect(JSON.parse(second.messages[0]).method).toBe("vault.code");
    expect(upstreamSockets).toHaveLength(1);
    expect(heldBridgeCount()).toBe(0);

    second.ws.send(JSON.stringify({ jsonrpc: "2.0", id: "r1", result: { value: "123456" } }));
    await waitFor(() => upstreamReceived.some((m) => m.includes("123456")));

    // Answered → a later disconnect closes Hermes normally (nothing to hold).
    second.ws.close(1000, "client_closed");
    await waitFor(() => upstreamClosed === 1);
    expect(heldBridgeCount()).toBe(0);
  });

  it("does not hand a held connection back to a login that was signed out meanwhile", async () => {
    const first = await connectClient();
    await waitFor(() => upstreamSockets.length === 1);
    upstreamSockets[0].send(request);
    await waitFor(() => first.messages.length === 1);
    first.ws.close(1000, "client_closed");
    await waitFor(() => heldBridgeCount() === 1);

    signedOut = true;
    await expect(connectClient()).rejects.toThrow("401");
    expect(heldBridgeCount()).toBe(0);
    await waitFor(() => upstreamClosed === 1);
  });

  const delta = (seq: number) =>
    JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.delta", session_id: "s1", seq, payload: { text: `t${seq}` } } });

  it("notices a phone that vanished without closing and sends again what it never got", async () => {
    process.env.HERMES_POCKET_WS_PING_MS = "60";
    try {
      // Never answers a ping, like a frozen app.
      const ws = new WebSocket(`ws://127.0.0.1:${bffPort}/api/ws`, { headers: { cookie: "sid=abc" }, autoPong: false });
      await new Promise((r) => ws.on("open", r));
      await waitFor(() => upstreamSockets.length === 1);
      ws.send(submit);
      await waitFor(() => upstreamReceived.length === 1);
      upstreamSockets[0].send(delta(1));
      await waitFor(() => heldBridgeCount() === 1);
      upstreamSockets[0].send(delta(2));
      upstreamSockets[0].send(delta(3));
      await new Promise((r) => setTimeout(r, 50));

      const back = await connectClient();
      await waitFor(() => back.messages.length === 3);
      expect(back.messages.map((m) => JSON.parse(m).params.seq)).toEqual([1, 2, 3]);
      // A living client stays connected and its confirmed events are not kept.
      await new Promise((r) => setTimeout(r, 200));
      expect(back.ws.readyState).toBe(WebSocket.OPEN);
      back.ws.close();
      await waitFor(() => heldBridgeCount() === 1);
      const again = await connectClient();
      upstreamSockets[0].send(delta(4));
      await waitFor(() => again.messages.length > 0);
      expect(again.messages.map((m) => JSON.parse(m).params.seq)).toEqual([4]);
      again.ws.close();
    } finally {
      delete process.env.HERMES_POCKET_WS_PING_MS;
    }
  });

  it("keeps a long answer while the phone is away and asks for a reload only when it is too much", async () => {
    const first = await connectClient();
    await waitFor(() => upstreamSockets.length === 1);
    first.ws.send(submit);
    await waitFor(() => upstreamReceived.length === 1);
    first.ws.close();
    await waitFor(() => heldBridgeCount() === 1);
    for (let i = 1; i <= 1200; i++) upstreamSockets[0].send(delta(i));
    await new Promise((r) => setTimeout(r, 150));
    const second = await connectClient();
    await waitFor(() => second.messages.length === 1200);
    second.ws.close();
    await waitFor(() => heldBridgeCount() === 1);
    const big = JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.delta", session_id: "s1", seq: 9, payload: { text: "x".repeat(3_000_000) } } });
    for (let i = 0; i < 3; i++) upstreamSockets[0].send(big);
    await new Promise((r) => setTimeout(r, 300));
    const third = await connectClient();
    await waitFor(() => third.messages.length >= 1);
    expect(JSON.parse(third.messages[0]).params.type).toBe("session.replay_gap");
    expect(third.messages).toHaveLength(1);
    third.ws.close();
  });

  const submit = JSON.stringify({ jsonrpc: "2.0", id: "hp-1", method: "prompt.submit", params: { text: "x" } });
  const complete = JSON.stringify({
    jsonrpc: "2.0",
    method: "event",
    params: { type: "message.complete", payload: {} },
  });

  it("keeps Hermes connected while a prompt runs and delivers a code request that arrives after the drop", async () => {
    const first = await connectClient();
    await waitFor(() => upstreamSockets.length === 1);
    first.ws.send(submit);
    await waitFor(() => upstreamReceived.length === 1);

    first.ws.terminate();
    await waitFor(() => heldBridgeCount() === 1);

    // The agent asks for the 2FA code while the phone is away.
    upstreamSockets[0].send(request);
    await new Promise((r) => setTimeout(r, 150));
    expect(upstreamClosed).toBe(0);

    const second = await connectClient();
    await waitFor(() => second.messages.length === 1);
    expect(JSON.parse(second.messages[0]).method).toBe("vault.code");
    expect(upstreamSockets).toHaveLength(1);
  });

  it("lets go of a held connection when the turn completes while the phone is away", async () => {
    const first = await connectClient();
    await waitFor(() => upstreamSockets.length === 1);
    first.ws.send(submit);
    await waitFor(() => upstreamReceived.length === 1);
    first.ws.terminate();
    await waitFor(() => heldBridgeCount() === 1);

    upstreamSockets[0].send(complete);
    await waitFor(() => upstreamClosed === 1);
    expect(heldBridgeCount()).toBe(0);
  });

  it("closes Hermes right away when no request is open", async () => {
    const first = await connectClient();
    await waitFor(() => upstreamSockets.length === 1);
    first.ws.close(1000, "client_closed");
    await waitFor(() => upstreamClosed === 1);
    expect(heldBridgeCount()).toBe(0);
  });

  it("closes the held Hermes connection after the grace period", async () => {
    process.env.HERMES_POCKET_WS_HOLD_MS = "150";
    const first = await connectClient();
    await waitFor(() => upstreamSockets.length === 1);
    upstreamSockets[0].send(request);
    await waitFor(() => first.messages.length === 1);
    first.ws.close(1000, "client_closed");
    await waitFor(() => upstreamClosed === 1);
    expect(heldBridgeCount()).toBe(0);
  });

  it("clears pending interactive approvals on approval.respond and approval.cancelled so they do not replay", async () => {
    const first = await connectClient();
    await waitFor(() => upstreamSockets.length === 1);

    // 1. Approval event answered via approval.respond -> no hold on disconnect
    upstreamSockets[0].send(
      JSON.stringify({
        jsonrpc: "2.0",
        method: "event",
        params: { type: "approval.request", payload: { prompt_id: "appr-1", description: "Test" } },
      })
    );
    await waitFor(() => first.messages.length === 1);
    first.ws.send(
      JSON.stringify({
        jsonrpc: "2.0",
        id: "hp-2",
        method: "approval.respond",
        params: { prompt_id: "appr-1", choice: "once" },
      })
    );
    await waitFor(() => upstreamReceived.some((m) => m.includes("approval.respond")));

    // 2. Second approval arrives and is cancelled by upstream -> also cleared
    upstreamSockets[0].send(
      JSON.stringify({
        jsonrpc: "2.0",
        method: "event",
        params: { type: "approval.requested", payload: { prompt_id: "appr-2", description: "Cancel me" } },
      })
    );
    await waitFor(() => first.messages.length === 2);
    upstreamSockets[0].send(
      JSON.stringify({
        jsonrpc: "2.0",
        method: "event",
        params: { type: "approval.cancelled", payload: { prompt_id: "appr-2" } },
      })
    );
    await waitFor(() => first.messages.length === 3);

    first.ws.close(1000, "client_closed");
    await waitFor(() => upstreamClosed === 1);
    expect(heldBridgeCount()).toBe(0);
  });

  it("replays a question that arrived while the app was away exactly once", async () => {
    const first = await connectClient();
    await waitFor(() => upstreamSockets.length === 1);
    upstreamSockets[0].send(request);
    await waitFor(() => first.messages.length === 1);
    first.ws.close(1000, "client_closed");
    await waitFor(() => heldBridgeCount() === 1);
    upstreamSockets[0].send(
      JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "clarify.request", payload: { prompt_id: "c-1" } } })
    );
    await new Promise((r) => setTimeout(r, 100));
    const second = await connectClient();
    await waitFor(() => second.messages.length >= 2);
    await new Promise((r) => setTimeout(r, 100));
    expect(second.messages.filter((m) => m.includes("clarify.request"))).toHaveLength(1);
    second.ws.close(1000, "client_closed");
  });
});
