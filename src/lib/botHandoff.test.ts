import { describe, expect, it } from "vitest";
import type { HermesProfile } from "../../shared/types";
import { extractDeliveryOutcomes, extractHandoffs, parseDeliveryAck, resolveHandoffTarget } from "./botHandoff";

const calls = [
  {
    id: "c1",
    type: "function",
    function: {
      name: "message_agent",
      arguments: JSON.stringify({ target: "@nina-recherche,@mia-einkauf", message: "Finde den besten Preis" }),
    },
  },
  { id: "c2", type: "function", function: { name: "web_search", arguments: "{}" } },
];

describe("bot hand-offs", () => {
  it("extracts message_agent calls from stored tool_calls (array or JSON string)", () => {
    const expected = [{ targets: ["nina-recherche", "mia-einkauf"], message: "Finde den besten Preis", callId: "c1" }];
    expect(extractHandoffs(calls)).toEqual(expected);
    expect(extractHandoffs(JSON.stringify(calls))).toEqual(expected);
  });
  it("ignores other tools, bad JSON and unsafe targets", () => {
    expect(extractHandoffs("kaputt")).toEqual([]);
    expect(extractHandoffs(null)).toEqual([]);
    const bad = [{ function: { name: "message_agent", arguments: JSON.stringify({ target: "@../x y", message: "a" }) } }];
    expect(extractHandoffs(bad)).toEqual([]);
  });
  it("resolves handles to profiles, with @hermes meaning the default profile", () => {
    const profiles = [
      { name: "default", display_name: "Hermes" },
      { name: "mia-einkauf", display_name: "Mia" },
    ] as unknown as HermesProfile[];
    expect(resolveHandoffTarget("@mia-einkauf", profiles).profile).toBe("mia-einkauf");
    expect(resolveHandoffTarget("hermes", profiles).profile).toBe("default");
    expect(resolveHandoffTarget("unbekannt", profiles)).toEqual({ profile: null, label: "unbekannt" });
  });
  it("hides private targets: no name, no profile for activity or the jump", () => {
    const profiles = [
      { name: "geheim", display_name: "Geheim", ui_meta: { "hermes-pocket": { private: true } } },
    ] as unknown as HermesProfile[];
    expect(resolveHandoffTarget("@geheim", profiles)).toEqual({ profile: null, label: "Privater Bot", private: true });
  });
  it("parses single, fan-out and failed acks", () => {
    expect(parseDeliveryAck('{"status":"queued","delivery_id":"d1","to":"@nina"}')).toEqual({
      entries: [{ to: "nina", deliveryId: "d1", failed: false }],
      failed: false,
    });
    expect(parseDeliveryAck('{"error":"NOT sent"}')).toEqual({ entries: [], failed: true });
    const fan = parseDeliveryAck({
      status: "queued",
      fan_out: [{ to: "@nina", status: "queued", delivery_id: "d1" }, { to: "@mia", error: "NOT sent" }],
    });
    expect(fan?.entries).toEqual([
      { to: "nina", deliveryId: "d1", failed: false },
      { to: "mia", failed: true },
    ]);
    expect(parseDeliveryAck("kein json")).toBeNull();
  });
  it("finds outcomes inside a wrapped notification and never keeps reply text", () => {
    const text =
      'Background process done. Output: {"outcome": "@nina answered.", "reply": "Geheimer Inhalt {x}", "status": "settled", "delivery_id": "d1"} Ende';
    expect(extractDeliveryOutcomes(text)).toEqual([{ deliveryId: "d1", status: "settled", replied: true }]);
    const fan = JSON.stringify({
      outcome: "@nina answered. @mia never answered within the wait",
      replies: [
        { to: "@nina", delivery_id: "d1", status: "settled", reply: "ja" },
        { to: "@mia", delivery_id: "d2", status: "pending" },
      ],
    });
    expect(extractDeliveryOutcomes(fan)).toEqual([
      { deliveryId: "d1", status: "settled", replied: true },
      { deliveryId: "d2", status: "pending", replied: false },
    ]);
    expect(JSON.stringify(extractDeliveryOutcomes(text))).not.toContain("Geheim");
  });
});

describe("v4.53.1 outcome reasons", () => {
  it("keeps an allowlisted target_state only for unsettled outcomes", () => {
    const open = JSON.stringify({ outcome: "x", status: "claimed", delivery_id: "d1", target_state: "waiting_clarify" });
    expect(extractDeliveryOutcomes(open)).toEqual([{ deliveryId: "d1", status: "claimed", replied: false, targetState: "waiting_clarify" }]);
    const odd = JSON.stringify({ outcome: "x", status: "claimed", delivery_id: "d1", target_state: "<b>" });
    expect(extractDeliveryOutcomes(odd)[0].targetState).toBeUndefined();
  });
});
