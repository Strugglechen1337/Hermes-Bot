import { describe, expect, it } from "vitest";
import { slimMessagesBody, slimWsFrame } from "./slimMessages.js";

const heavy = {
  id: 7,
  role: "assistant",
  content: "Hallo",
  reasoning: "kurz überlegt",
  tool_calls: [{ function: { name: "x" } }],
  timestamp: 1,
  codex_reasoning_items: [{ encrypted_content: "x".repeat(5000) }],
  codex_message_items: [{}],
  reasoning_details: [{}],
  api_content: "raw",
  absorbed_message_uids: ["a"],
  tool_call_uids: ["b"],
};

describe("slimming stored messages", () => {
  it("drops the model's bookkeeping from a REST page and keeps the app's fields", () => {
    const out = JSON.parse(slimMessagesBody(JSON.stringify({ session_id: "s", messages: [heavy], pagination: { limit: 500 } }))!);
    expect(out.session_id).toBe("s");
    expect(out.pagination).toEqual({ limit: 500 });
    expect(out.messages[0]).toEqual({ id: 7, role: "assistant", content: "Hallo", reasoning: "kurz überlegt", tool_calls: [{ function: { name: "x" } }], timestamp: 1 });
  });

  it("slims a WebSocket snapshot reply and leaves other frames alone", () => {
    const frame = { jsonrpc: "2.0", id: "3", result: { session_id: "s", running: false, messages: [heavy] } };
    const out = JSON.parse(slimWsFrame(frame)!);
    expect(out.id).toBe("3");
    expect(out.result.running).toBe(false);
    expect(out.result.messages[0].codex_reasoning_items).toBeUndefined();
    expect(slimWsFrame({ method: "event", params: { type: "message.delta" } })).toBeNull();
    expect(slimWsFrame({ id: "4", result: { ok: true } })).toBeNull();
    expect(slimMessagesBody("not json")).toBeNull();
  });
});
