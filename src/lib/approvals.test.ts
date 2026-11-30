import { describe, expect, it } from "vitest";
import { approvalReplyText, pendingApprovals } from "./approvals";
import type { ApprovalDto } from "./hermesApi";

const a = (id: string, createdAt: number, status: ApprovalDto["status"] = "pending"): ApprovalDto => ({
  id,
  bot: "clara-it",
  title: `NAS-Update ${id}`,
  detail: "",
  createdAt,
  status,
});

describe("approvals in the app", () => {
  it("answers in the user's own words", () => {
    expect(approvalReplyText({ title: "NAS-Update installieren" }, "approve")).toBe("✅ Freigegeben: NAS-Update installieren");
    expect(approvalReplyText({ title: "NAS-Update installieren" }, "decline")).toBe("❌ Abgelehnt: NAS-Update installieren");
  });

  it("shows open requests, the longest waiting first", () => {
    expect(pendingApprovals([a("b", 2), a("a", 1), a("c", 3, "approved")]).map((x) => x.id)).toEqual(["a", "b"]);
  });
});
