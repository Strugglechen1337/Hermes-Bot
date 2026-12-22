import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import type { ServerConfig } from "./config.js";
import { slimWsFrame } from "./slimMessages.js";

function toWsOrigin(httpOrigin: string): string {
  const url = new URL(httpOrigin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.origin;
}

/**
 * Mints a real session-bound 30s single-use WebSocket ticket from Hermes using the
 * caller's own session cookies. Never bypasses Hermes authentication.
 */
async function mintHermesWsTicket(
  config: ServerConfig,
  cookieHeader: string | undefined
): Promise<{ ok: true; ticket: string } | { ok: false; status: number; reason: string }> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": "hermes-pocket-bff/0.1",
  };
  if (cookieHeader) {
    headers.Cookie = cookieHeader;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`${config.hermesBaseUrl}/api/auth/ws-ticket`, {
      method: "POST",
      headers,
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        reason: res.status === 401 ? "unauthenticated" : `ws_ticket_failed_${res.status}`,
      };
    }
    const data = (await res.json()) as { ticket?: string };
    if (!data?.ticket) {
      return { ok: false, status: 502, reason: "missing_ticket" };
    }
    return { ok: true, ticket: data.ticket };
  } catch {
    clearTimeout(timeout);
    return { ok: false, status: 502, reason: "upstream_unreachable" };
  }
}

/**
 * When the phone app is backgrounded (e.g. to read an SMS code or approve a login in another
 * app) iOS closes the browser WebSocket. Hermes treats a closed socket as "user declined" for any
 * open server request (2FA code, approval, clarify) and the agent aborts the task. To survive that,
 * the bridge keeps the upstream socket alive for a short grace period while such a request is
 * unanswered, and hands it to the same user's next WebSocket (replaying the open requests).
 * The default stays below Hermes's own 180 s request timeout.
 */
const DEFAULT_HOLD_MS = 170_000;
/** A long answer is thousands of tiny frames; past this the app is told to load the chat again. */
const MAX_BUFFERED_BYTES = 8 * 1024 * 1024;
/**
 * A phone that drops out of the network or freezes the app often never closes its connection. Without a check the
 * bridge kept writing into the void: questions and answers from that time were lost.
 */
const DEFAULT_PING_MS = 20_000;
const MAX_QUEUED_CLIENT_MESSAGES = 64;

interface QueuedFrame {
  data: Buffer | string;
  isBinary: boolean;
}

interface Bridge {
  key: string;
  upstream: WebSocket;
  client: WebSocket | null;
  /** Unanswered Hermes -> client requests (id -> raw frame text), replayed after a reconnect. */
  pendingRequests: Map<string, string>;
  /** Events that arrived while no client was attached. */
  buffered: QueuedFrame[];
  bufferedBytes: number;
  /** Events were dropped because the buffer was full. */
  overflowed: boolean;
  /** Events sent to the client since its last sign of life: sent again if it turns out to be gone. */
  unconfirmed: QueuedFrame[];
  /** A prompt is running (client sent prompt.submit, no message.complete/error yet). */
  busySince: number | null;
  /** Client messages sent before the upstream socket finished connecting. */
  clientQueue: QueuedFrame[];
  holdTimer: NodeJS.Timeout | null;
}

const heldBridges = new Map<string, Bridge>();

export function heldBridgeCount(): number {
  return heldBridges.size;
}

function holdMs(): number {
  const raw = process.env.HERMES_POCKET_WS_HOLD_MS;
  if (raw === undefined || raw === "") return DEFAULT_HOLD_MS;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_HOLD_MS;
}

function pingMs(): number {
  const parsed = Number(process.env.HERMES_POCKET_WS_PING_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_PING_MS;
}

function bufferEvent(bridge: Bridge, item: QueuedFrame) {
  if (bridge.overflowed) return;
  bridge.bufferedBytes += item.data.length;
  if (bridge.bufferedBytes > MAX_BUFFERED_BYTES) {
    bridge.overflowed = true;
    bridge.buffered = [];
    bridge.bufferedBytes = 0;
    return;
  }
  bridge.buffered.push(item);
}

function sessionKey(cookieHeader: string | undefined): string {
  return createHash("sha256")
    .update(cookieHeader || "anonymous")
    .digest("hex");
}

function takeHeldBridge(key: string): Bridge | null {
  const held = heldBridges.get(key);
  if (!held) return null;
  heldBridges.delete(key);
  if (held.holdTimer) {
    clearTimeout(held.holdTimer);
    held.holdTimer = null;
  }
  if (held.upstream.readyState !== WebSocket.OPEN) return null;
  return held;
}

function dropHeldBridge(key: string): void {
  const held = takeHeldBridge(key);
  if (held) safeClose(held.upstream, 1000, "login_expired");
}

/** Only a clear "no" from Hermes counts: a slow or failing check must not cost the user an open request. */
async function isLoginRefused(config: ServerConfig, cookie: string | undefined): Promise<boolean> {
  try {
    const res = await fetch(`${config.hermesBaseUrl}/api/auth/me`, {
      headers: { Accept: "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      redirect: "manual",
      signal: AbortSignal.timeout(3000),
    });
    await res.body?.cancel();
    return res.status === 401;
  } catch {
    return false;
  }
}

function safeClose(ws: WebSocket, code: number, reason: string) {
  if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
    const validCode = code >= 1000 && code <= 4999 && code !== 1005 && code !== 1006 ? code : 1000;
    try {
      ws.close(validCode, reason.slice(0, 120));
    } catch {
      ws.terminate();
    }
  }
}

function parseFrame(data: Buffer | string, isBinary: boolean): Record<string, unknown> | null {
  if (isBinary) return null;
  try {
    const parsed: unknown = JSON.parse(typeof data === "string" ? data : data.toString("utf8"));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function holdBridge(bridge: Bridge) {
  bridge.client = null;
  // The app skips what it already has (every event is numbered), so sending these again is safe.
  for (const item of bridge.unconfirmed.splice(0)) bufferEvent(bridge, item);
  const previous = heldBridges.get(bridge.key);
  if (previous && previous !== bridge) {
    if (previous.holdTimer) clearTimeout(previous.holdTimer);
    safeClose(previous.upstream, 1000, "replaced_by_newer_hold");
  }
  heldBridges.set(bridge.key, bridge);
  armHoldTimer(bridge);
}

/** A turn that never reports completion must not pin the socket forever. */
const MAX_BUSY_MS = 15 * 60_000;

function isBusy(bridge: Bridge): boolean {
  return bridge.busySince !== null && Date.now() - bridge.busySince < MAX_BUSY_MS;
}

/**
 * Hold while the user still owes an answer OR while the agent is working: a 2FA code request can
 * arrive seconds after the phone dropped the socket, and without a connected client Hermes
 * declines it instantly.
 */
function shouldHold(bridge: Bridge): boolean {
  return (
    bridge.upstream.readyState === WebSocket.OPEN &&
    (bridge.pendingRequests.size > 0 || isBusy(bridge))
  );
}

function releaseHeld(bridge: Bridge, reason: string) {
  if (bridge.holdTimer) {
    clearTimeout(bridge.holdTimer);
    bridge.holdTimer = null;
  }
  if (heldBridges.get(bridge.key) === bridge) heldBridges.delete(bridge.key);
  safeClose(bridge.upstream, 1000, reason);
}

function armHoldTimer(bridge: Bridge) {
  if (bridge.holdTimer) clearTimeout(bridge.holdTimer);
  bridge.holdTimer = setTimeout(() => {
    bridge.holdTimer = null;
    releaseHeld(bridge, "client_closed");
  }, holdMs());
  bridge.holdTimer.unref?.();
}

function attachClient(bridge: Bridge, clientWs: WebSocket) {
  bridge.client = clientWs;
  bridge.unconfirmed = [];

  let alive = true;
  let sentBeforePing = 0;
  const heartbeat = setInterval(() => {
    if (clientWs.readyState !== WebSocket.OPEN) return;
    if (!alive) {
      // "close" follows and holds the Hermes connection if something is still running.
      clientWs.terminate();
      return;
    }
    alive = false;
    sentBeforePing = bridge.unconfirmed.length;
    clientWs.ping();
  }, pingMs());
  heartbeat.unref?.();
  clientWs.on("pong", () => {
    alive = true;
    if (bridge.client === clientWs) bridge.unconfirmed.splice(0, sentBeforePing);
    sentBeforePing = 0;
  });
  clientWs.once("close", () => clearInterval(heartbeat));

  clientWs.on("message", (data, isBinary) => {
    const payload = isBinary
      ? Buffer.isBuffer(data)
        ? data
        : Buffer.from(data as ArrayBuffer)
      : data.toString();
    const frame = parseFrame(payload, isBinary);
    if (frame && frame.method === "prompt.submit") {
      bridge.busySince = Date.now();
    }
    if (frame && (frame.method === "clarify.respond" || frame.method === "approval.respond")) {
      const kindPrefix = frame.method.startsWith("approval") ? "approval" : "clarify";
      const fParams = frame.params && typeof frame.params === "object" ? (frame.params as Record<string, unknown>) : null;
      const promptId = fParams?.prompt_id !== undefined && fParams?.prompt_id !== null ? String(fParams.prompt_id).trim() : "";
      for (const [reqId, raw] of bridge.pendingRequests.entries()) {
        if (promptId && (reqId === promptId || reqId.endsWith(`:${promptId}`) || raw.includes(`"${promptId}"`))) {
          bridge.pendingRequests.delete(reqId);
        } else if (!promptId && raw.includes(`"${kindPrefix}`)) {
          bridge.pendingRequests.delete(reqId);
        } else if (kindPrefix === "clarify" && raw.includes('"clarify')) {
          bridge.pendingRequests.delete(reqId);
        }
      }
    }
    if (
      frame &&
      frame.id !== undefined &&
      frame.id !== null &&
      typeof frame.method !== "string" &&
      ("result" in frame || "error" in frame)
    ) {
      bridge.pendingRequests.delete(String(frame.id));
    }
    if (bridge.upstream.readyState === WebSocket.OPEN) {
      bridge.upstream.send(payload, { binary: isBinary });
    } else if (
      bridge.upstream.readyState === WebSocket.CONNECTING &&
      bridge.clientQueue.length < MAX_QUEUED_CLIENT_MESSAGES
    ) {
      bridge.clientQueue.push({ data: payload, isBinary });
    }
  });

  clientWs.on("close", (code, reason) => {
    if (bridge.client !== clientWs) return;
    if (shouldHold(bridge)) {
      holdBridge(bridge);
      return;
    }
    safeClose(bridge.upstream, code, reason.toString("utf8") || "client_closed");
  });

  clientWs.on("error", () => {
    if (bridge.client !== clientWs) return;
    if (shouldHold(bridge)) {
      holdBridge(bridge);
      return;
    }
    safeClose(bridge.upstream, 1011, "client_ws_error");
  });
}

function replayToClient(bridge: Bridge, clientWs: WebSocket) {
  for (const frame of bridge.pendingRequests.values()) {
    if (clientWs.readyState === WebSocket.OPEN) clientWs.send(frame);
  }
  const buffered = bridge.buffered.splice(0);
  bridge.bufferedBytes = 0;
  if (bridge.overflowed) {
    bridge.overflowed = false;
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "session.replay_gap", payload: {} } }));
    }
  }
  for (const item of buffered) {
    if (clientWs.readyState !== WebSocket.OPEN) continue;
    clientWs.send(item.data, { binary: item.isBinary });
    bridge.unconfirmed.push(item);
  }
}

export function attachHermesWsBridge(
  wss: WebSocketServer,
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  config: ServerConfig
): void {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(req.url || "/", "http://localhost");
  } catch {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.destroy();
    return;
  }
  if (parsedUrl.pathname !== "/api/ws") {
    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
    return;
  }

  // Enforce Origin check on browser WS upgrades
  const origin = req.headers.origin;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const expectedHost = String(Array.isArray(host) ? host[0] : host)
        .split(",")[0]
        .trim()
        .toLowerCase();
      if (originHost !== expectedHost) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
    } catch {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }
  }

  const key = sessionKey(req.headers.cookie);

  let socketClosed = false;
  socket.once("close", () => {
    socketClosed = true;
  });

  void (async () => {
    try {
      // Same user returning within the grace period: reuse the held upstream (no new ticket needed).
      // v4.59.1: but only while the login is still good; a signed-out cookie must not get the connection back.
      if (heldBridges.has(key) && (await isLoginRefused(config, req.headers.cookie))) {
        dropHeldBridge(key);
        if (!socketClosed && !socket.destroyed) {
          socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
          socket.destroy();
        }
        return;
      }
      const held = takeHeldBridge(key);
      if (held) {
        if (socketClosed || socket.destroyed) {
          holdBridge(held);
          return;
        }
        wss.handleUpgrade(req, socket, head, (clientWs) => {
          attachClient(held, clientWs);
          replayToClient(held, clientWs);
        });
        return;
      }

      const ticketResult = await mintHermesWsTicket(config, req.headers.cookie);
      if (socketClosed || socket.destroyed) return;
      if (!ticketResult.ok) {
        const statusLine =
          ticketResult.status === 401 ? "401 Unauthorized" : "502 Bad Gateway";
        socket.write(`HTTP/1.1 ${statusLine}\r\n\r\n`);
        socket.destroy();
        return;
      }

      const upstreamWsUrl = `${toWsOrigin(config.hermesBaseUrl)}/api/ws?ticket=${encodeURIComponent(
        ticketResult.ticket
      )}`;

      wss.handleUpgrade(req, socket, head, (clientWs) => {
        const upstreamWs = new WebSocket(upstreamWsUrl, {
          headers: {
            "User-Agent": "hermes-pocket-bff/0.1",
          },
          handshakeTimeout: 10_000,
        });

        const bridge: Bridge = {
          key,
          upstream: upstreamWs,
          client: null,
          pendingRequests: new Map(),
          buffered: [],
          bufferedBytes: 0,
          overflowed: false,
          unconfirmed: [],
          busySince: null,
          clientQueue: [],
          holdTimer: null,
        };

        upstreamWs.on("open", () => {
          while (bridge.clientQueue.length > 0 && upstreamWs.readyState === WebSocket.OPEN) {
            const msg = bridge.clientQueue.shift()!;
            upstreamWs.send(msg.data, { binary: msg.isBinary });
          }
        });

        upstreamWs.on("message", (data, isBinary) => {
          const frame = parseFrame(data as Buffer, isBinary);
          const isServerRequest =
            !!frame &&
            typeof frame.method === "string" &&
            frame.method !== "event" &&
            frame.id !== undefined &&
            frame.id !== null;
          if (isServerRequest) {
            bridge.pendingRequests.set(String(frame.id), (data as Buffer).toString("utf8"));
          }
          const params = frame && typeof frame.params === "object" ? (frame.params as Record<string, unknown> | null) : null;
          const eventType = frame && frame.method === "event" && params ? params.type : undefined;
          const eventPayload =
            params && params.payload && typeof params.payload === "object"
              ? (params.payload as Record<string, unknown>)
              : null;
          const isInteractiveEvent =
            eventType === "clarify.request" ||
            eventType === "approval.request" ||
            eventType === "approval.requested";
          if (isInteractiveEvent) {
            const promptId =
              eventPayload?.id ??
              eventPayload?.prompt_id ??
              eventPayload?.request_id ??
              eventPayload?.approval_id ??
              params?.id ??
              params?.prompt_id ??
              params?.request_id ??
              params?.approval_id ??
              `${Date.now()}`;
            bridge.pendingRequests.set(`event:${String(eventType)}:${String(promptId)}`, (data as Buffer).toString("utf8"));
          }
          if (eventType === "message.complete" || eventType === "error") {
            bridge.busySince = null;
          }
          // Prune expired, cancelled, or externally settled server requests so stale dialogs never replay on reconnect
          if (eventType === "request.cancel") {
            const cancelledId =
              eventPayload?.id ?? eventPayload?.request_id ?? params?.id ?? params?.request_id;
            if (cancelledId !== undefined && cancelledId !== null) {
              bridge.pendingRequests.delete(String(cancelledId));
              for (const reqId of bridge.pendingRequests.keys()) {
                if (reqId.endsWith(`:${String(cancelledId)}`)) {
                  bridge.pendingRequests.delete(reqId);
                }
              }
            }
          }
          if (
            eventType === "approval.settled" ||
            eventType === "approval.cancelled" ||
            eventType === "clarify.settled" ||
            eventType === "vault.settled"
          ) {
            const prefix = String(eventType).split(".")[0];
            const settledId =
              eventPayload?.id ??
              eventPayload?.prompt_id ??
              eventPayload?.request_id ??
              eventPayload?.approval_id ??
              params?.id ??
              params?.prompt_id ??
              params?.request_id ??
              params?.approval_id;
            const hasSettledId = settledId !== undefined && settledId !== null && String(settledId).trim() !== "";
            const exactIdStr = hasSettledId ? String(settledId) : "";
            for (const [reqId, raw] of bridge.pendingRequests.entries()) {
              if (hasSettledId) {
                const exactKeyMatch = reqId === exactIdStr || reqId.endsWith(`:${exactIdStr}`);
                const exactJsonMatch =
                  raw.includes(`"${exactIdStr}"`) ||
                  raw.includes(`:${exactIdStr},`) ||
                  raw.includes(`:${exactIdStr}}`);
                if (exactKeyMatch || exactJsonMatch) {
                  bridge.pendingRequests.delete(reqId);
                }
              } else if (raw.includes(`"${prefix}`)) {
                bridge.pendingRequests.delete(reqId);
              }
            }
          }
          const client = bridge.client;
          if (!client && heldBridges.get(key) === bridge) {
            if (isServerRequest || isInteractiveEvent) {
              // The user still has time to come back: restart the grace period from now.
              armHoldTimer(bridge);
            } else if (!shouldHold(bridge)) {
              // Turn finished while the phone was away and nothing is waiting: let go.
              releaseHeld(bridge, "turn_complete");
              return;
            }
          }
          // A session snapshot (open/resume a chat): without the model's bookkeeping (see slimMessages.ts)
          const slim = slimWsFrame(frame);
          const out: Buffer | string = slim ?? (data as Buffer);
          const outBinary = slim ? false : isBinary;
          // Open questions are kept in pendingRequests and answers to calls belong to the old connection.
          const replayable = eventType !== undefined && !isInteractiveEvent;
          const item: QueuedFrame = {
            data: typeof out === "string" ? Buffer.from(out, "utf8") : out,
            isBinary: outBinary,
          };
          if (client && client.readyState === WebSocket.OPEN) {
            client.send(out, { binary: outBinary });
            if (replayable) bridge.unconfirmed.push(item);
          } else if (replayable) {
            // Held while the app is in the background, or its connection is just closing: keep for the reconnect.
            if (client) bridge.unconfirmed.push(item);
            else bufferEvent(bridge, item);
          }
        });

        upstreamWs.on("close", (code, reason) => {
          if (bridge.holdTimer) clearTimeout(bridge.holdTimer);
          if (heldBridges.get(key) === bridge) heldBridges.delete(key);
          if (bridge.client) safeClose(bridge.client, code, reason.toString("utf8") || "upstream_closed");
        });

        upstreamWs.on("error", () => {
          if (bridge.client) safeClose(bridge.client, 1011, "upstream_ws_error");
        });

        attachClient(bridge, clientWs);
      });
    } catch {
      try {
        if (!socket.destroyed) socket.destroy();
      } catch {
        // ignore
      }
    }
  })();
}
