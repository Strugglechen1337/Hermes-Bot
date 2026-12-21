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
}

type EventListener = (event: HermesGatewayEvent) => void;
type StateListener = (state: WsConnectionState) => void;
type ServerRequestListener = (req: HermesServerRequest) => void;

/** Transport closed after send, before a response. The gateway may already be acting. */
export class UnconfirmedSubmission extends Error {}

const UNCONFIRMED_ON_DROP_METHODS = new Set(["prompt.submit", "groups.send"]);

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
        const activeWs = this.ws;
        this.call("gateway.ping", {}, 4_000).catch(() => {
          if (this.ws === activeWs) {
            this.forceTearDown(activeWs, "resume_ping_timeout");
          }
        });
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
        const event: HermesGatewayEvent = {
          type: frame.params.type,
          payload: (frame.params.payload && typeof frame.params.payload === "object"
            ? frame.params.payload
            : {}) as Record<string, unknown>,
          sessionId: typeof frame.params.session_id === "string" ? frame.params.session_id : undefined,
          seq: typeof frame.params.seq === "number" ? frame.params.seq : undefined,
        };
        for (const listener of this.eventListeners) {
          listener(event);
        }
        return;
      }

      // Server -> Client RPC request (has both method and id, e.g. clarify)
      if (typeof frame.method === "string" && frame.id !== undefined && frame.id !== null) {
        const req: HermesServerRequest = {
          id: frame.id,
          method: frame.method,
          params: (frame.params && typeof frame.params === "object" ? frame.params : {}) as Record<string, unknown>,
        };
        if (this.serverRequestListeners.size > 0) {
          for (const listener of this.serverRequestListeners) {
            listener(req);
          }
        } else {
          // Decline politely if no handler is mounted for this request
          this.sendErrorResponse(req.id, 4404, "No active view to answer this request.");
        }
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

    return new Promise<T>((resolve, reject) => {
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
        this.ws!.send(payload);
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }
}

export const hermesWs = new HermesWsClient();
