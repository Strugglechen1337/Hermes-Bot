import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HermesWsClient, UnconfirmedSubmission } from "./hermesWs";

class Socket {
  static OPEN = 1;
  static CONNECTING = 0;
  static sockets: Socket[] = [];
  readyState = 0;
  onopen?: () => void;
  onclose?: (event: {code:number}) => void;
  onmessage?: (event: {data:string}) => void;
  send = vi.fn();
  close = vi.fn(() => { this.readyState = 3; });
  constructor() { Socket.sockets.push(this); }
  open() { this.readyState = 1; this.onopen?.(); }
}
let client: HermesWsClient;
beforeEach(() => {
  vi.useFakeTimers();
  Socket.sockets = [];
  vi.stubGlobal("WebSocket", Socket);
  client = new HermesWsClient();
  client.connect();
});
afterEach(() => {
  client.disconnect();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it("replaces a stalled handshake even without a resume event", () => {
  const first = Socket.sockets[0];
  vi.advanceTimersByTime(16000);
  expect(first.close).toHaveBeenCalledOnce();
  expect(Socket.sockets).toHaveLength(2);
  Socket.sockets[1].open();
  vi.advanceTimersByTime(16000);
  expect(client.getState()).toBe("connected");
  expect(Socket.sockets).toHaveLength(2);
});
it("ignores delayed messages from a superseded connection", () => {
  const old = Socket.sockets[0];
  old.open();
  const receive = vi.fn();
  client.onEvent(receive);
  client.disconnect();
  client.connect();
  const current = Socket.sockets[1];
  current.open();
  const frame = {data: JSON.stringify({method:"event", params:{type:"message.delta",payload:{text:"test"}}})};
  old.onmessage?.(frame);
  current.onmessage?.(frame);
  expect(receive).toHaveBeenCalledOnce();
});
it("stops automatic retries after sign-out or authorization failure", () => {
  Socket.sockets[0].onclose?.({code:4401});
  vi.advanceTimersByTime(60000);
  expect(client.getState()).toBe("unauthorized");
  expect(Socket.sockets).toHaveLength(1);
  client.connect();
  client.disconnect();
  vi.advanceTimersByTime(60000);
  expect(Socket.sockets).toHaveLength(2);
});

it("distinguishes a dropped acknowledgement from a send that never started", async () => {
  await expect(client.call("prompt.submit")).rejects.not.toBeInstanceOf(UnconfirmedSubmission);
  Socket.sockets[0].open();
  const response = client.call("prompt.submit");
  Socket.sockets[0].onclose?.({code:1006});
  await expect(response).rejects.toBeInstanceOf(UnconfirmedSubmission);
});
it("treats a timed out submit as unconfirmed but keeps other RPC errors separate", async () => {
  Socket.sockets[0].open();
  const submit = client.call("prompt.submit", {}, 100);
  const groupSend = client.call("groups.send", {}, 100);
  const ping = client.call("gateway.ping", {}, 100);
  vi.advanceTimersByTime(101);
  await expect(submit).rejects.toBeInstanceOf(UnconfirmedSubmission);
  await expect(groupSend).rejects.toBeInstanceOf(UnconfirmedSubmission);
  await expect(ping).rejects.not.toBeInstanceOf(UnconfirmedSubmission);
});
