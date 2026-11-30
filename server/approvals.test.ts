import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createApproval, decideApproval, loadApprovals, visibleApprovals } from "./approvals.js";

describe("approvals", () => {
  it("stores a request once, decides it once and keeps decided ones visible for a day", () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-appr-"));
    const now = 1_000_000_000_000;
    const first = createApproval({ bot: "clara-it", title: "NAS-Update installieren", detail: "DSM 7.2.2" }, now, dataDir);
    expect(first.isNew).toBe(true);
    const again = createApproval({ bot: "clara-it", title: "NAS-Update installieren" }, now + 1000, dataDir);
    expect(again.isNew).toBe(false);
    expect(again.approval.id).toBe(first.approval.id);
    expect(loadApprovals(dataDir)).toHaveLength(1);

    const decided = decideApproval(first.approval.id, "approve", now + 5000, dataDir);
    expect(decided.status).toBe("approved");
    expect(() => decideApproval(first.approval.id, "decline", now + 6000, dataDir)).toThrow(/schon entschieden/);
    expect(visibleApprovals(loadApprovals(dataDir), now + 3600_000)).toHaveLength(1);
    expect(visibleApprovals(loadApprovals(dataDir), now + 2 * 24 * 3600_000)).toHaveLength(0);
  });

  it("refuses requests without a valid bot or title", () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-appr-"));
    expect(() => createApproval({ bot: "../x", title: "a" }, 1, dataDir)).toThrow();
    expect(() => createApproval({ bot: "mika", title: "  " }, 1, dataDir)).toThrow();
  });
});
