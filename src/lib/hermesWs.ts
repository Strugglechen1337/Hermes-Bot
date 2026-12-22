import type {
  HermesServerRequest,
  JsonRpcEventFrame,
  JsonRpcResponse,
} from "../../shared/types";

export type WsConnectionState = "disconnected" | "connecting" | "connected" | "unauthorized";

export interface HermesGatewayEvent {
  type: string;
  payload: Record<string, unknown>;
  sessionId?: string;
  seq?: number;
  /** The queued send this frame belongs to (Hermes stamps it on every frame of a turn). */
  admissionId?: string;
}

/** One stored frame of a session, as `session.events.since` returns it. */
type EventParams = Record<string, unknown>;

export interface ReplayResult {
  events?: EventParams[];
  replay_epoch?: string;
  last_sequence?: number;
  snapshot_required?: boolean;
}

type EventListener = (event: HermesGatewayEvent) => void;
type StateListener = (state: WsConnectionState) => void;
type ServerRequestListener = (req: HermesServerRequest) => void;

/** Transport closed after send, before a response. The gateway may already be acting. */
export class UnconfirmedSubmission extends Error {}

const UNCONFIRMED_ON_DROP_METHODS = new Set(["prompt.submit", "groups.send"]);

/** A send without an answer for this long: check whether the connection is still alive. */
const SEND_PROBE_MS = 4_000;
const PROBE_TIMEOUT_MS = 3_000;

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/**
 * Hermes puts the turn's number and the send's id next to the payload, not into it. The app reads both from
 * the payload, so they are copied there (without them "Stopp" named an old turn and was refused).
 */
function toGatewayEvent(params: EventParams): HermesGatewayEvent {
  const payload = { ...asRecord(params.payload) };
  if (payload.execution_generation === undefined && typeof params.execution_generation === "number") {
    payload.execution_generation = params.execution_generation;
  }
  const persisted = asRecord(payload.persisted_turn);
  if (payload.submission_id === undefined && typeof persisted.submission_id === "string") {
    payload.submission_id = persisted.submission_id;
  }
  return {
    type: String(params.type),
    payload,
    sessionId: typeof params.session_id === "string" ? params.session_id : undefined,
    seq: typeof params.seq === "number" ? params.seq : undefined,
    admissionId: typeof params.admission_id === "string" ? params.admission_id : undefined,
  };
}

interface PendingRpc {
  method: string;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class HermesWsClient {
  private ws: WebSocket | null = null;
  private state: WsConnectionState = "disconnected";
  private shouldReconnect = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private handshakeTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private nextId = 1;
  private pending = new Map<string, PendingRpc>();
  private queuedResponses: { payload: string; queuedAt: number }[] = [];
  private eventListeners = new Set<EventListener>();
  private stateListeners = new Set<StateListener>();
  private serverRequestListeners = new Set<ServerRequestListener>();
  /** Per session: the newest event already handled, so a repeat is dropped and a gap can be filled. */
  private cursors = new Map<string, { epoch: string; seq: number }>();

  getState(): WsConnectionState {
    return this.state;
  }

  onEvent(listener: EventListener): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  onStateChange(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.state);
    return () => this.stateListeners.delete(listener);
  }

  onServerRequest(listener: ServerRequestListener): () => void {
    this.serverRequestListeners.add(listener);
    return () => this.serverRequestListeners.delete(listener);
  }

  private setState(next: WsConnectionState): void {
    if (this.state === next) return;
    this.state = next;
    for (const listener of this.stateListeners) {
      listener(next);
    }
  }

  private emitEvent(params: EventParams): void {
    const sid = typeof params.session_id === "string" ? params.session_id : "";
    const epoch = typeof params.replay_epoch === "string" ? params.replay_epoch : "";
    const seq = typeof params.seq === "number" ? params.seq : 0;
    if (sid && epoch && seq > 0) {
      const last = this.cursors.get(sid);
      if (last && last.epoch === epoch && seq <= last.seq) return;
      this.cursors.set(sid, { epoch, seq });
    }
    const event = toGatewayEvent(params);
    for (const listener of this.eventListeners) listener(event);
  }

  private emitServerRequest(req: HermesServerRequest): void {
    if (this.serverRequestListeners.size > 0) {
      for (const listener of this.serverRequestListeners) listener(req);
    } else {
      // Decline politely if no handler is mounted for this request
      this.sendErrorResponse(req.id, 4404, "No active view to answer this request.");
    }
  }

  /** A session snapshot already contains everything up to `seq`: older frames must not be applied again. */
  noteCursor(sessionId: string, epoch: unknown, seq: unknown): void {
    if (!sessionId || typeof epoch !== "string" || !epoch || typeof seq !== "number") return;
    const last = this.cursors.get(sessionId);
    if (last && last.epoch === epoch && last.seq >= seq) return;
    this.cursors.set(sessionId, { epoch, seq });
  }

  eventsSince(sessionId: string, profile: string, epoch: string, seq: number): Promise<ReplayResult> {
    return this.call<ReplayResult>(
      "session.events.since",
      { session_id: sessionId, profile, replay_epoch: epoch, last_sequence: Math.max(0, seq) },
      8_000
    );
  }

  /**
   * After a reconnect: fetches exactly the events missed meanwhile and hands them to the listeners as if the
   * connection had never dropped. False when Hermes no longer has them all; the chat then has to be reloaded.
   */
  async catchUp(sessionId: string, profile: string): Promise<boolean> {
    const last = this.cursors.get(sessionId);
    if (!last) return false;
    const replay = await this.eventsSince(sessionId, profile, last.epoch, last.seq);
    if (!Array.isArray(replay?.events) || replay.snapshot_required !== false) {
      this.cursors.delete(sessionId);
      return false;
    }
    for (const params of replay.events) {
      if (params && typeof params.type === "string") this.emitEvent({ session_id: sessionId, ...params });
    }
    return true;
  }

  /** Shows a question again that Hermes reports as still open (its first delivery went to a lost connection). */
  redeliverRequests(list: unknown): void {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      const req = asRecord(item);
      if (typeof req.method !== "string" || (typeof req.id !== "string" && typeof req.id !== "number")) continue;
      this.emitServerRequest({ id: req.id, method: req.method, params: asRecord(req.params) });
    }
  }

  /** Closes a connection that no longer answers, so the reconnect starts now instead of at the next heartbeat. */
  private probe(target: WebSocket, reason: string): void {
    this.call("gateway.ping", {}, PROBE_TIMEOUT_MS).catch(() => {
      if (this.ws === target) this.forceTearDown(target, reason);
    });
  }

  private resumeListenerInstalled = false;

  private connectingSince = 0;

  /**
   * iOS suspends the PWA when the user switches to another app (e.g. to read an SMS code).
   * On return, reconnect immediately instead of waiting for the backoff timer so the
   * server can replay any still-open request (2FA code, approval).
   */
  private installResumeListener(): void {
    if (this.resumeListenerInstalled || typeof document === "undefined") return;
    this.resumeListenerInstalled = true;
    const onResume = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (!this.shouldReconnect) return;
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        // Probe half-open TCP sockets after iOS standby/network roaming and force teardown on timeout
        this.probe(this.ws, "resume_ping_timeout");
        return;
      }
      if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
        if (Date.now() - this.connectingSince > 6_000) {
          this.forceTearDown(this.ws, "connecting_timeout");
        }
        return;
      }
      this.reconnectAttempt = 0;
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      this.openSocket();
    };
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("pageshow", onResume);
    window.addEventListener("online", onResume);
  }

  private forceTearDown(targetWs: WebSocket, reason: string): void {
    if (this.ws !== targetWs) return;
    this.ws = null;
    this.clearTimers();
    this.rejectAllPending("Gateway-Verbindung unterbrochen");
    try {
      targetWs.close(4000, reason);
    } catch {
      // ignore
    }
    this.setState("disconnected");
    if (this.shouldReconnect) {
      this.reconnectAttempt = 0;
      this.openSocket();
    }
  }

  connect(): void {
    this.installResumeListener();
    this.shouldReconnect = true;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.openSocket();
  }

  disconnect(): void {
    this.shouldReconnect = false;
    this.clearTimers();
    this.queuedResponses = [];
    this.cursors.clear();
    this.rejectAllPending("Verbindung getrennt");
    if (this.ws) {
      try {
        this.ws.close(1000, "client_disconnect");
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.setState("disconnected");
  }

  private clearHandshakeTimer(): void {
    if (this.handshakeTimer !== null) clearTimeout(this.handshakeTimer);
    this.handshakeTimer = null;
  }

  private clearTimers(): void {
    this.clearHandshakeTimer();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private rejectAllPending(reason: string): void {
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(
        UNCONFIRMED_ON_DROP_METHODS.has(entry.method) ? new UnconfirmedSubmission(reason) : new Error(reason)
      );
    }
    this.pending.clear();
  }

  private buildWsUrl(): string {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/api/ws`;
  }

  private openSocket(): void {
    this.clearTimers();
    this.connectingSince = Date.now();
    this.setState("connecting");

    const ws = new WebSocket(this.buildWsUrl());
    this.ws = ws;
    // A stalled handshake has no heartbeat yet and may never produce a close event.
    this.handshakeTimer = setTimeout(() => {
      if (this.ws === ws && ws.readyState === WebSocket.CONNECTING) {
        this.forceTearDown(ws, "handshake_timeout");
      }
    }, 15_000);

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.clearHandshakeTimer();
      this.reconnectAttempt = 0;
      this.setState("connected");
      this.startHeartbeat();
      // Announce interactive client capabilities so Hermes sends server->client
      // requests (clarify, connection prompts) instead of skipping them.
      this.call("client.capabilities", { server_requests: true }, 10_000).catch(() => {
        // Optional on older servers
      });
      // Flush any server-request answers (e.g. ClarifyCard taps) queued during a brief reconnect
      if (this.queuedResponses.length > 0) {
        const now = Date.now();
        const toSend = this.queuedResponses.splice(0);
        for (const item of toSend) {
          if (now - item.queuedAt <= 30_000 && this.ws?.readyState === WebSocket.OPEN) {
            this.ws.send(item.payload);
          }
        }
      }
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws || typeof ev.data !== "string") return;
      let frame: JsonRpcResponse & Partial<JsonRpcEventFrame> & { method?: string; params?: Record<string, unknown> };
      try {
        frame = JSON.parse(ev.data) as JsonRpcResponse &
          Partial<JsonRpcEventFrame> & { method?: string; params?: Record<string, unknown> };
      } catch {
        return;
      }

      // Server -> Client event notification
      if (frame.method === "event" && frame.params && typeof frame.params.type === "string") {
        this.emitEvent(frame.params as unknown as EventParams);
        return;
      }

      // Server -> Client RPC request (has both method and id, e.g. clarify)
      if (typeof frame.method === "string" && frame.id !== undefined && frame.id !== null) {
        this.emitServerRequest({
          id: frame.id,
          method: frame.method,
          params: asRecord(frame.params),
        });
        return;
      }

      // RPC response frame
      if (frame.id !== undefined && frame.id !== null) {
        const key = String(frame.id);
        const pending = this.pending.get(key);
        if (pending) {
          this.pending.delete(key);
          clearTimeout(pending.timer);
          if (frame.error) {
            const dataObj =
              frame.error.data && typeof frame.error.data === "object"
                ? (frame.error.data as Record<string, unknown>)
                : null;
            const detail =
              typeof dataObj?.detail === "string" && dataObj.detail.trim()
                ? dataObj.detail.trim()
                : "";
            const msg = detail
              ? `${frame.error.message}: ${detail}`
              : frame.error.message || `RPC-Fehler ${frame.error.code}`;
            pending.reject(new Error(msg));
          } else {
            pending.resolve(frame.result);
          }
        }
      }
    };

    ws.onerror = () => {
      // Close handler will manage state and reconnection
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.clearTimers();
      this.rejectAllPending("Gateway-Verbindung unterbrochen");

      if (ev.code === 4401 || ev.code === 4001 || ev.code === 1008) {
        this.shouldReconnect = false;
        this.queuedResponses = [];
        this.setState("unauthorized");
        return;
      }

      this.setState("disconnected");
      if (this.shouldReconnect) {
        const delayMs = Math.min(12_000, 1000 * Math.pow(1.6, this.reconnectAttempt));
        this.reconnectAttempt += 1;
        this.reconnectTimer = setTimeout(() => {
          if (this.shouldReconnect) this.openSocket();
        }, delayMs);
      }
    };
  }

  private startHeartbeat(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      const activeWs = this.ws;
      if (activeWs?.readyState === WebSocket.OPEN) {
        this.call("gateway.ping", {}, 10_000).catch(() => {
          // Tear down half-open/zombie WebSocket immediately so reconnect kicks in
          if (this.ws === activeWs) {
            this.forceTearDown(activeWs, "heartbeat_timeout");
          }
        });
      }
    }, 25_000);
  }

  sendResponse(id: string | number, result: Record<string, unknown>): void {
    const payload = JSON.stringify({ jsonrpc: "2.0", id, result });
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(payload);
      return;
    }
    // Never silently drop a user's Clarify/Approval answer during a brief mobile WS reconnect:
    // queue it to flush immediately on open and kick a reconnect if needed.
    if (this.queuedResponses.length >= 10) this.queuedResponses.shift();
    this.queuedResponses.push({ payload, queuedAt: Date.now() });
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
      this.connect();
    }
  }

  sendErrorResponse(id: string | number, code: number, message: string): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }));
  }

  async call<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = 30_000
  ): Promise<T> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error("Keine aktive Verbindung zum Hermes-Gateway.");
    }

    const id = `hp-${this.nextId++}`;
    const payload = JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params,
    });

    const socket = this.ws;
    return new Promise<T>((resolve, reject) => {
      if (UNCONFIRMED_ON_DROP_METHODS.has(method)) {
        // After standby a dead connection can still look open; do not let a message wait for the heartbeat.
        setTimeout(() => {
          if (this.pending.has(id) && this.ws === socket) this.probe(socket, "send_unanswered");
        }, SEND_PROBE_MS);
      }
      const timer = setTimeout(() => {
        this.pending.delete(id);
        const message = `Zeitüberschreitung bei ${method}`;
        reject(UNCONFIRMED_ON_DROP_METHODS.has(method) ? new UnconfirmedSubmission(message) : new Error(message));
      }, timeoutMs);

      this.pending.set(id, {
        method,
        resolve: (val) => resolve(val as T),
        reject,
        timer,
      });

      try {
        socket.send(payload);
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }
}

export const hermesWs = new HermesWsClient();
