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

const event = (seq: number, text: string, epoch = "e1") => ({
  type: "message.delta", session_id: "s1", seq, replay_epoch: epoch, execution_generation: 4, admission_id: "adm", payload: { text },
});
const push = (socket: Socket, params: unknown) => socket.onmessage?.({ data: JSON.stringify({ method: "event", params }) });
/** Answers the newest request the client sent. */
const reply = (socket: Socket, method: string, result: unknown) => {
  const frame = socket.send.mock.calls.map((c) => JSON.parse(String(c[0]))).filter((f) => f.method === method).at(-1);
  socket.onmessage?.({ data: JSON.stringify({ id: frame.id, result }) });
  return frame;
};

it("copies the turn number and the send id to where the app reads them", () => {
  const socket = Socket.sockets[0];
  socket.open();
  const seen = vi.fn();
  client.onEvent(seen);
  push(socket, event(1, "a"));
  expect(seen.mock.calls[0][0]).toMatchObject({ admissionId: "adm", payload: { text: "a", execution_generation: 4 } });
  push(socket, { type: "message.complete", session_id: "s1", payload: { text: "a", persisted_turn: { submission_id: "sub-1" } } });
  expect(seen.mock.calls[1][0].payload.submission_id).toBe("sub-1");
});
it("fetches exactly what was missed after a reconnect and never applies an event twice", async () => {
  const seen: unknown[] = [];
  client.onEvent((e) => seen.push(e.payload.text));
  Socket.sockets[0].open();
  push(Socket.sockets[0], event(1, "a"));
  push(Socket.sockets[0], event(2, "b"));
  Socket.sockets[0].onclose?.({ code: 1006 });
  vi.advanceTimersByTime(1500);
  const socket = Socket.sockets[1];
  socket.open();
  const caught = client.catchUp("s1", "nova");
  const asked = reply(socket, "session.events.since", { snapshot_required: false, events: [event(2, "b"), event(3, "c"), event(4, "d")] });
  expect(asked.params).toEqual({ session_id: "s1", profile: "nova", replay_epoch: "e1", last_sequence: 2 });
  await expect(caught).resolves.toBe(true);
  push(socket, event(4, "d"));
  push(socket, event(5, "e"));
  // After a restart Hermes counts from the start again.
  push(socket, event(1, "neu", "e2"));
  expect(seen).toEqual(["a", "b", "c", "d", "e", "neu"]);
});
it("asks for a reload when Hermes no longer has everything", async () => {
  Socket.sockets[0].open();
  await expect(client.catchUp("s1", "nova")).resolves.toBe(false);
  push(Socket.sockets[0], event(1, "a"));
  const caught = client.catchUp("s1", "nova");
  reply(Socket.sockets[0], "session.events.since", { snapshot_required: true, events: [] });
  await expect(caught).resolves.toBe(false);
});
it("notices a dead connection while a message waits for its confirmation", async () => {
  Socket.sockets[0].open();
  const submit = client.call("prompt.submit");
  const result = expect(submit).rejects.toBeInstanceOf(UnconfirmedSubmission);
  await vi.advanceTimersByTimeAsync(7_100);
  await result;
  expect(Socket.sockets).toHaveLength(2);
});
it("shows questions again that are still open", () => {
  const seen = vi.fn();
  client.onServerRequest(seen);
  client.redeliverRequests([{ id: "r1", method: "vault.code", params: { session_id: "s1" } }, { id: null, method: "x" }, null]);
  expect(seen).toHaveBeenCalledOnce();
  expect(seen.mock.calls[0][0]).toEqual({ id: "r1", method: "vault.code", params: { session_id: "s1" } });
});
