import { describe, expect, it } from "vitest";
import { cleanHandoverSummary, handoverMessage } from "./handover";

describe("chat handover", () => {
  it("carries only the summary into the new chat", () => {
    const summary = "- NAS-Update wartet auf Freigabe\n\n\n\n- Paket kommt Di.\n[SUMMARY: Erledigt: x]";
    expect(cleanHandoverSummary(summary)).toBe("- NAS-Update wartet auf Freigabe\n\n- Paket kommt Di.");
    const msg = handoverMessage(summary);
    expect(msg.startsWith("📋 Übergabe aus dem letzten Chat:")).toBe(true);
    expect(msg).toContain("- Paket kommt Di.");
    expect(msg).not.toContain("[SUMMARY");
  });

  it("caps very long summaries", () => {
    expect(cleanHandoverSummary("a".repeat(9000))).toHaveLength(4000);
  });
});
