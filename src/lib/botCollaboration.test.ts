import { describe, expect, it } from "vitest";
import type { HermesProfile, HermesSessionSummary } from "../../shared/types";
import {
  BOT_CHAT_TITLE,
  buildGroupMembersPayload,
  deriveShortBotCallName,
  getBotHandle,
  pickPreferredBotSession,
} from "./botCollaboration";

const sampleProfiles: HermesProfile[] = [
  {
    name: "default",
    is_default: true,
    model: "gpt-6.1-terra",
    provider: "openai-codex",
    has_env: true,
    skill_count: 5,
    gateway_running: true,
    description: "Haupt-Assistent",
    display_name: "Hermes",
    bot_title: "",
  },
  {
    name: "clara-it",
    is_default: false,
    model: "gpt-6.1-terra",
    provider: "openai-codex",
    has_env: true,
    skill_count: 2,
    gateway_running: true,
    description: "IT-Spezialistin",
    display_name: "Clara-it",
    bot_title: "",
  },
];

describe("botCollaboration", () => {
  it("builds strict Hermes groups.create member payloads with member_id, handle, and local target", () => {
    const members = buildGroupMembersPayload(["default", "clara-it"], sampleProfiles);
    expect(members).toEqual([
      {
        member_id: "hermes",
        profile: "default",
        handle: "hermes",
        display_name: "Hermes",
        target: { kind: "local", profile: "default" },
      },
      {
        member_id: "clara-it",
        profile: "clara-it",
        handle: "clara-it",
        display_name: "Clara-it",
        target: { kind: "local", profile: "clara-it" },
      },
    ]);
  });

  it("keeps default handle as default if a named hermes profile exists", () => {
    expect(getBotHandle("default", ["default", "hermes"])).toBe("default");
    expect(getBotHandle("default", ["default", "mika"])).toBe("hermes");
  });

  it("prefers canonical Bot Chat and ignores background subagent/oneshot sessions", () => {
    const sessions: HermesSessionSummary[] = [
      { id: "s-sub", title: "Subagent: Check", source: "subagent" },
      { id: "s-one", title: null, source: "oneshot" },
      { id: "s-bot", title: BOT_CHAT_TITLE, source: "local" },
      { id: "s-old", title: "Alte Frage", source: "local" },
    ];
    expect(pickPreferredBotSession(sessions)?.id).toBe("s-bot");

    const withoutCanonical: HermesSessionSummary[] = [
      { id: "s-sub", title: "Subagent: Check", source: "subagent" },
      { id: "s-one", title: null, source: "oneshot" },
      { id: "s-chat", title: "PowerShell", source: "local" },
    ];
    expect(pickPreferredBotSession(withoutCanonical)?.id).toBe("s-chat");
  });

  it("derives short call names for natural teammate mentions without @", () => {
    expect(deriveShortBotCallName("clara-it")).toBe("Clara");
    expect(deriveShortBotCallName("Anna-coding")).toBe("Anna");
    expect(deriveShortBotCallName("nina-recherche")).toBe("Nina");
    expect(deriveShortBotCallName("mika")).toBe("Mika");
    expect(deriveShortBotCallName("default")).toBe("Hermes");
  });

  it("never picks routine, helper, bridge or unknown-source sessions as the chat history", () => {
    const sessions = [
      { id: "s-cron", title: "Morgenbriefing", source: "cron", last_active: 900 },
      { id: "s-mesh", title: null, source: "astra-mesh-reboot", last_active: 800 },
      { id: "s-peer", title: null, source: "bot_peer_dm", last_active: 700 },
      { id: "s-chat", title: BOT_CHAT_TITLE, source: "local", last_active: 100 },
    ] as unknown as HermesSessionSummary[];
    expect(pickPreferredBotSession(sessions)?.id).toBe("s-chat");
    expect(pickPreferredBotSession(sessions.slice(0, 3))).toBeNull();
  });

  it("keeps the real history: canonical chat beats newer side chats and empty fresh sessions", () => {
    // Haupt-Bot: a newer side chat from another client must not replace "Bot Chat".
    const main = [
      { id: "side", title: "Home Assistent api key", source: "local", last_active: 500, message_count: 127 },
      { id: "canon", title: BOT_CHAT_TITLE, source: "local", last_active: 400, message_count: 79 },
      { id: "tool", title: "Mit OK antworten", source: "tool", last_active: 900, message_count: 2 },
    ] as unknown as HermesSessionSummary[];
    expect(pickPreferredBotSession(main)?.id).toBe("canon");
    // Private bot: its own canonical title, an empty newer session must not hide it.
    const priv = [
      { id: "empty", title: null, source: "gui", last_active: 900, message_count: 0 },
      { id: "hi", title: "Hi Emma", source: "local", last_active: 800, message_count: 2 },
      { id: "priv", title: "Privater Chat", source: "local", last_active: 700, message_count: 58 },
    ] as unknown as HermesSessionSummary[];
    expect(pickPreferredBotSession(priv, "Privater Chat")?.id).toBe("priv");
    // No canonical chat: newest session with messages, not the empty one.
    expect(pickPreferredBotSession(priv.slice(0, 2))?.id).toBe("hi");
  });
});
