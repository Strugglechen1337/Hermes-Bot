import { describe, expect, it } from "vitest";
import type { HermesProfile } from "../../shared/types";
import { extractHandoffs, resolveHandoffTarget } from "./botHandoff";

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
    const expected = [{ targets: ["nina-recherche", "mia-einkauf"], message: "Finde den besten Preis" }];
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
});
