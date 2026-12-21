import { describe, expect, it } from "vitest";
import type { HermesChatMessage } from "../../shared/types";
import { normalizeMessages } from "./hermesApi";
import {
  addLiveHandoff,
  applyLiveResult,
  pendingLiveHandoffs,
  resolveHandoffStatuses,
} from "./handoffStatus";

const user = (content: string): HermesChatMessage => ({ role: "user", content });
const call = (targets: string[], message: string, callId?: string): HermesChatMessage => ({
  role: "assistant",
  content: "",
  handoffs: [{ targets, message, ...(callId ? { callId } : {}) }],
});
const ack = (callId: string, body: unknown): HermesChatMessage => ({
  role: "tool",
  content: JSON.stringify(body),
  tool_call_id: callId,
});
const outcome = (deliveryId: string, status: string, replied: boolean): HermesChatMessage => ({
  role: "tool",
  content: "",
  delivery_outcomes: [{ deliveryId, status, replied }],
});

describe("hand-off status", () => {
  it("keeps two identical requests to different bots apart", () => {
    const msgs = [
      user("Frag beide"),
      call(["nina"], "Preis?", "c1"),
      ack("c1", { status: "queued", delivery_id: "d1", to: "@nina" }),
      call(["mia"], "Preis?", "c2"),
      ack("c2", { status: "queued", delivery_id: "d2", to: "@mia" }),
      outcome("d2", "settled", true),
    ];
    const s = resolveHandoffStatuses(msgs);
    expect(s.get("1:0")?.targets).toEqual({ nina: "open" });
    expect(s.get("3:0")?.targets).toEqual({ mia: "answered" });
  });

  it("does not carry an answer over to the same request in a later round", () => {
    const msgs = [
      user("Runde 1"),
      call(["nina"], "Preis?", "c1"),
      ack("c1", { status: "queued", delivery_id: "d1" }),
      outcome("d1", "settled", true),
      user("Runde 2"),
      call(["nina"], "Preis?", "c1"), // an id reused in a later round links only to its own round
      outcome("d1", "settled", true), // old delivery again: belongs to round 1
    ];
    const s = resolveHandoffStatuses(msgs);
    expect(s.get("1:0")?.targets.nina).toBe("answered");
    expect(s.get("5:0")?.targets.nina).toBe("open");
  });

  it("ignores an outcome that arrives before its ack (swapped order) and results of other ids", () => {
    const msgs = [
      user("x"),
      call(["nina"], "A", "c1"),
      outcome("d1", "settled", true),
      ack("c9", { status: "queued", delivery_id: "d1" }),
      ack("c1", { status: "queued", delivery_id: "d1" }),
    ];
    expect(resolveHandoffStatuses(msgs).get("1:0")?.targets.nina).toBe("open");
  });

  it("stays open without ids and when an id is used twice in one round", () => {
    const msgs = [
      user("x"),
      call(["nina"], "A"),
      ack("c1", { status: "queued", delivery_id: "d1" }),
      outcome("d1", "settled", true),
      call(["mia"], "B", "c2"),
      call(["mia"], "C", "c2"),
      ack("c2", { status: "queued", delivery_id: "d2" }),
      outcome("d2", "settled", true),
    ];
    const s = resolveHandoffStatuses(msgs);
    expect(s.get("1:0")?.targets.nina).toBe("open");
    expect(s.get("4:0")?.targets.mia).toBe("open");
    expect(s.get("5:0")?.targets.mia).toBe("open");
  });

  it("maps fan-out acks and outcomes per target, failures included", () => {
    const msgs = [
      user("x"),
      call(["nina", "mia", "lea"], "Termin?", "c1"),
      ack("c1", {
        status: "queued",
        fan_out: [
          { to: "@nina", status: "queued", delivery_id: "d1" },
          { to: "@mia", status: "queued", delivery_id: "d2" },
          { to: "@lea", error: "NOT sent" },
        ],
      }),
      {
        role: "tool",
        content: "",
        delivery_outcomes: [
          { deliveryId: "d2", status: "settled", replied: false },
          { deliveryId: "d1", status: "settled", replied: true },
        ],
      } as HermesChatMessage,
    ];
    expect(resolveHandoffStatuses(msgs).get("1:0")?.targets).toEqual({
      nina: "answered",
      mia: "finished",
      lea: "failed",
    });
  });

  it("never invents a per-target answer from a multi-target ack without names", () => {
    const msgs = [
      user("x"),
      call(["nina", "mia"], "A", "c1"),
      ack("c1", { status: "queued", delivery_id: "d1" }),
      outcome("d1", "settled", true),
    ];
    expect(resolveHandoffStatuses(msgs).get("1:0")?.targets).toEqual({ nina: "open", mia: "open" });
  });

  it("marks a failed call and pending outcomes", () => {
    const msgs = [
      user("x"),
      call(["nina"], "A", "c1"),
      ack("c1", { error: "Delivery to @nina failed to start" }),
      call(["mia"], "B", "c2"),
      ack("c2", { status: "queued", delivery_id: "d2" }),
      outcome("d2", "claimed", false),
    ];
    const s = resolveHandoffStatuses(msgs);
    expect(s.get("1:0")?.targets.nina).toBe("failed");
    expect(s.get("3:0")?.targets.mia).toBe("open");
  });

  it("works end to end from stored rows (tool_call_id and hidden wake-up rows)", () => {
    const rows = [
      { id: 1, role: "user", content: "Frag Nina" },
      {
        id: 2,
        role: "assistant",
        content: "",
        tool_calls: [{ id: "c1", function: { name: "message_agent", arguments: '{"target":"@nina","message":"Hallo"}' } }],
      },
      { id: 3, role: "tool", tool_call_id: "c1", content: '{"status":"queued","delivery_id":"d1","to":"@nina"}' },
      {
        id: 4,
        role: "user",
        display_kind: "hidden",
        content: 'done {"outcome": "@nina answered.", "reply": "ok", "status": "settled", "delivery_id": "d1"}',
      },
    ];
    const msgs = normalizeMessages(rows);
    expect(msgs[2].tool_call_id).toBe("c1");
    expect(msgs[3]).toMatchObject({ role: "tool", content: "" });
    expect(resolveHandoffStatuses(msgs).get("1:0")?.targets.nina).toBe("answered");
  });
});

describe("live hand-offs", () => {
  it("merges start/progress events of one call and keeps repeated real calls", () => {
    let live = addLiveHandoff([], { targets: ["nina"], message: "A", callId: "c1" });
    live = addLiveHandoff(live, { targets: ["nina"], message: "A", callId: "c1" });
    live = addLiveHandoff(live, { targets: ["nina"], message: "A", callId: "c2" });
    expect(live).toHaveLength(2);
  });

  it("applies a live result only to the call with the same id", () => {
    let live = addLiveHandoff([], { targets: ["nina"], message: "A", callId: "c1" });
    live = addLiveHandoff(live, { targets: ["mia"], message: "A", callId: "c2" });
    live = applyLiveResult(live, "c2", '{"error":"NOT sent"}');
    expect(live[0].status.targets.nina).toBe("open");
    expect(live[1].status.targets.mia).toBe("failed");
  });

  it("drops a live call once the stored history has it, by id or by text in the latest round only", () => {
    const live = [
      ...addLiveHandoff([], { targets: ["nina"], message: "A", callId: "c1" }),
      ...addLiveHandoff([], { targets: ["mia"], message: "B" }),
      ...addLiveHandoff([], { targets: ["mia"], message: "B" }).map((x) => ({ ...x, handoff: { ...x.handoff, message: "B " } })),
    ];
    const history = [user("alt"), call(["mia"], "B"), user("neu"), call(["nina"], "A", "c1"), call(["mia"], "B")];
    const rest = pendingLiveHandoffs(history, live);
    // c1 is stored; one "B" is matched in the latest round; the second identical "B" stays visible.
    expect(rest).toHaveLength(1);
    expect(rest[0].handoff.targets).toEqual(["mia"]);
    // The same text only in an earlier round does not hide a live call.
    expect(pendingLiveHandoffs([user("alt"), call(["mia"], "B"), user("neu")], live.slice(1, 2))).toHaveLength(1);
  });
});
