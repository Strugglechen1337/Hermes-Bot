import { describe, expect, it } from "vitest";
import { isUnsupportedMethodError, parseLiveDeliveries, sameLiveDeliveries } from "./botDeliveries";

describe("bot_delivery.list", () => {
  it("keeps ids and states only, never previews or error text", () => {
    const map = parseLiveDeliveries({
      sender: "hermes",
      deliveries: [
        { delivery_id: "d1", target: "nina", state: "waiting_on_you", waiting_on: "clarify", since: 1, preview: "Geheimer Text" },
        { delivery_id: "d2", target: "mia", state: "failed", reason: "unknown_outcome", error: "intern", since: 2 },
        { delivery_id: "d3", target: "lea", state: "working", since: 3 },
        { delivery_id: "../x", state: "working" },
        { delivery_id: "d4", state: "erfunden" },
      ],
    });
    expect([...map.values()]).toEqual([
      { deliveryId: "d1", state: "waiting_on_you", waitingOn: "clarify" },
      { deliveryId: "d2", state: "failed", unknownOutcome: true },
      { deliveryId: "d3", state: "working" },
    ]);
    expect(JSON.stringify([...map.values()])).not.toMatch(/Geheim|intern|nina/);
    expect(parseLiveDeliveries(null).size).toBe(0);
  });
  it("recognizes only Hermes' unknown-method answer as unsupported", () => {
    expect(isUnsupportedMethodError(new Error("unknown method: bot_delivery.list — not available on this Hermes backend"))).toBe(true);
    expect(isUnsupportedMethodError(new Error("storage_unavailable: OSError"))).toBe(false);
    expect(isUnsupportedMethodError(new Error("session not found"))).toBe(false);
  });
  it("compares polls by state", () => {
    const a = parseLiveDeliveries({ deliveries: [{ delivery_id: "d1", state: "queued" }] });
    const b = parseLiveDeliveries({ deliveries: [{ delivery_id: "d1", state: "queued" }] });
    const c = parseLiveDeliveries({ deliveries: [{ delivery_id: "d1", state: "working" }] });
    expect(sameLiveDeliveries(a, b)).toBe(true);
    expect(sameLiveDeliveries(a, c)).toBe(false);
  });
});
