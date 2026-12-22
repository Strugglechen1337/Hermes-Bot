import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildArchiveChatTitle,
  buildAutoHandoverMessage,
  evaluateHandoverCandidate,
  loadAutoHandoverState,
  saveAutoHandoverState,
  type HandoverCandidate,
} from "./autoHandover.js";

function baseCandidate(overrides: Partial<HandoverCandidate> = {}): HandoverCandidate {
  return {
    bot: "clara-it",
    sessionId: "local-abc123",
    messageCount: 620,
    lastActiveMs: 1_700_000_000_000,
    lastRole: "assistant",
    lastContent: "Alles erledigt, der Dienst läuft wieder.",
    isPrivate: false,
    hasPendingApproval: false,
    alreadyHandedOver: false,
    ...overrides,
  };
}

describe("autoHandover guardrails", () => {
  const opts = {
    nowMs: 1_700_000_000_000 + 60 * 60_000, // 60 min idle
    minMessages: 500,
    idleMinutes: 30,
  };

  it("allows an idle non-private chat above the message threshold", () => {
    expect(evaluateHandoverCandidate(baseCandidate(), opts)).toBeNull();
  });

  it("skips private bots, pending approvals, and already-handed-over sessions", () => {
    expect(evaluateHandoverCandidate(baseCandidate({ isPrivate: true }), opts)).toBe("private_bot");
    expect(evaluateHandoverCandidate(baseCandidate({ hasPendingApproval: true }), opts)).toBe("pending_approval");
    expect(evaluateHandoverCandidate(baseCandidate({ alreadyHandedOver: true }), opts)).toBe("already_handed_over");
  });

  it("skips chats below threshold or recently active", () => {
    expect(evaluateHandoverCandidate(baseCandidate({ messageCount: 499 }), opts)).toBe("below_threshold");
    expect(
      evaluateHandoverCandidate(baseCandidate({ lastActiveMs: opts.nowMs - 10 * 60_000 }), opts)
    ).toBe("recently_active");
  });

  it("skips chats waiting on an open question or interactive verification card", () => {
    expect(
      evaluateHandoverCandidate(baseCandidate({ lastContent: "Soll ich das wirklich übernehmen?" }), opts)
    ).toBe("open_bot_question");
    expect(
      evaluateHandoverCandidate(
        baseCandidate({ lastContent: "Bitte gib den Code ein. [VERIFY_REQUEST: code | SMS]" }),
        opts
      )
    ).toBe("open_interactive_request");
  });

  it("strips app tags from handover summary and persists state cleanly", () => {
    const msg = buildAutoHandoverMessage("• Punkt 1 [REACT: 👍]\n• Punkt 2");
    expect(msg).not.toContain("[REACT:");
    expect(msg).toContain("Punkt 1");

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-handover-"));
    try {
      const initial = loadAutoHandoverState(dir);
      expect(initial.enabled).toBe(true);
      saveAutoHandoverState({ ...initial, enabled: false, handedOverSessionIds: ["local-1"] }, dir);
      const reloaded = loadAutoHandoverState(dir);
      expect(reloaded.enabled).toBe(false);
      expect(reloaded.handedOverSessionIds).toEqual(["local-1"]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("builds a dated German archive title for rotated Bot Chats", () => {
    const title = buildArchiveChatTitle(new Date(2026, 11, 7, 4, 10).getTime());
    expect(title).toBe("Archiv · Bot Chat (07.12. 04:10)");
  });
});
