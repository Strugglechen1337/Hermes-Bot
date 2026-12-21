import { describe, expect, it } from "vitest";
import type { HermesChatMessage } from "../../shared/types";
import { normalizeMessages } from "./hermesApi";
import {
  addLiveHandoff,
  openDeliveryIds,
  overlayLiveDeliveries,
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

describe("v4.53.1: open reasons, parsed acks and cache", () => {
  it("shows Hermes' reason for an open target and clears it once settled", () => {
    const base = [
      user("x"),
      call(["nina"], "A", "c1"),
      { role: "tool", content: "", tool_call_id: "c1", delivery_ack: { entries: [{ to: "", deliveryId: "d1", failed: false }], failed: false } } as HermesChatMessage,
      { role: "tool", content: "", delivery_outcomes: [{ deliveryId: "d1", status: "claimed", replied: false, targetState: "waiting_approval" }] } as HermesChatMessage,
    ];
    const open = resolveHandoffStatuses(base).get("1:0");
    expect(open?.targets.nina).toBe("open");
    expect(open?.reasons?.nina).toBe("waiting_approval");
    const done = resolveHandoffStatuses([...base, outcome("d1", "settled", true)]).get("1:0");
    expect(done?.targets.nina).toBe("answered");
    expect(done?.reasons?.nina).toBeUndefined();
  });

  it("keeps an ambiguous delivery open as 'unclear' instead of failed", () => {
    const msgs = [user("x"), call(["nina"], "A", "c1"), ack("c1", { status: "queued", delivery_id: "d1" }), outcome("d1", "ambiguous", false)];
    const s = resolveHandoffStatuses(msgs).get("1:0");
    expect(s?.targets.nina).toBe("open");
    expect(s?.reasons?.nina).toBe("unclear");
  });

  it("does not treat a combined background-process notice as a human turn", () => {
    const notice: HermesChatMessage = { role: "user", content: "[IMPORTANT: 2 background process results arrived while this session was busy]" };
    const msgs = [user("x"), call(["nina"], "A", "c1"), notice, ack("c1", { status: "queued", delivery_id: "d1" }), outcome("d1", "settled", true)];
    expect(resolveHandoffStatuses(msgs).get("1:0")?.targets.nina).toBe("answered");
  });
});

describe("v4.53.2: wait over per Hermes", () => {
  it("marks open targets whose wait ended, and clears it when the answer still arrives", () => {
    const base = [
      user("x"),
      call(["nina"], "A", "c1"),
      ack("c1", { status: "queued", delivery_id: "d1" }),
      { role: "tool", content: "", delivery_outcomes: [{ deliveryId: "d1", status: "claimed", replied: false, targetState: "working" }] } as HermesChatMessage,
    ];
    const s = resolveHandoffStatuses(base).get("1:0");
    expect(s?.expired?.nina).toBe(true);
    expect(s?.reasons?.nina).toBe("working");
    const later = resolveHandoffStatuses([...base, outcome("d1", "settled", true)]).get("1:0");
    expect(later?.targets.nina).toBe("answered");
    expect(later?.expired?.nina).toBeUndefined();
  });
  it("does not mark an ambiguous delivery as wait-over", () => {
    const msgs = [user("x"), call(["nina"], "A", "c1"), ack("c1", { status: "queued", delivery_id: "d1" }), outcome("d1", "ambiguous", false)];
    expect(resolveHandoffStatuses(msgs).get("1:0")?.expired).toBeUndefined();
  });
});

describe("v4.54.0: Hermes' live request list", () => {
  const live = (rows: Record<string, unknown>[]) =>
    new Map(rows.map((r) => [String(r.deliveryId), r as { state: string; waitingOn?: "approval" | "clarify"; unknownOutcome?: boolean }]));
  const fan = () => {
    const msgs = [
      user("x"),
      call(["nina", "mia", "lea", "tom"], "A", "c1"),
      ack("c1", {
        status: "queued",
        fan_out: [
          { to: "@nina", delivery_id: "d1", status: "queued" },
          { to: "@mia", delivery_id: "d2", status: "queued" },
          { to: "@lea", delivery_id: "d3", status: "queued" },
          { to: "@tom", delivery_id: "d4", status: "queued" },
        ],
      }),
      outcome("d4", "settled", true),
    ];
    return resolveHandoffStatuses(msgs).get("1:0");
  };

  it("records the delivery id per target and lists only open ones", () => {
    const s = fan();
    expect(s?.deliveries).toEqual({ nina: "d1", mia: "d2", lea: "d3", tom: "d4" });
    expect(openDeliveryIds(s).sort()).toEqual(["d1", "d2", "d3"]);
  });

  it("overlays queued, running, waiting and failed states by delivery id", () => {
    const s = overlayLiveDeliveries(
      fan(),
      live([
        { deliveryId: "d1", state: "waiting_on_you", waitingOn: "approval" },
        { deliveryId: "d2", state: "working" },
        { deliveryId: "d3", state: "failed" },
        { deliveryId: "d4", state: "working" }, // already answered: untouched
        { deliveryId: "d9", state: "working" }, // not ours: ignored
      ])
    );
    expect(s?.targets).toEqual({ nina: "open", mia: "open", lea: "failed", tom: "answered" });
    expect(s?.reasons).toEqual({ nina: "waiting_approval", mia: "working" });
  });

  it("keeps an unknown outcome open and a request missing from the list unchanged", () => {
    const base = fan();
    const s = overlayLiveDeliveries(base, live([{ deliveryId: "d1", state: "failed", unknownOutcome: true }]));
    expect(s?.targets.nina).toBe("open");
    expect(s?.reasons?.nina).toBe("unclear");
    expect(s?.targets.mia).toBe("open");
    expect(s?.reasons?.mia).toBeUndefined();
    expect(overlayLiveDeliveries(base, new Map())).toBe(base);
  });

  it("gives live calls their delivery ids from the live tool result", () => {
    let l = addLiveHandoff([], { targets: ["nina"], message: "A", callId: "c1" });
    l = applyLiveResult(l, "c1", '{"status":"queued","delivery_id":"d7","to":"@nina"}');
    expect(l[0].status.deliveries).toEqual({ nina: "d7" });
    expect(overlayLiveDeliveries(l[0].status, live([{ deliveryId: "d7", state: "queued" }]))?.reasons).toEqual({ nina: "queued" });
  });
});
