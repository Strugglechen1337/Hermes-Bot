import { describe, expect, it } from "vitest";
import { BACKGROUND_SESSION_SOURCES, looksLikeGroupRoomMessages } from "./hermesApi";
import { pickSessionForUnreadCheck } from "./unreadStore";

describe("group room sessions stay out of the bot's own chat", () => {
  it("recognises a group turn by its first prompt", () => {
    expect(
      looksLikeGroupRoomMessages([
        { role: "user", content: '[Discussion: "Shopping Squad"] You are @mia-einkauf, one participant…' },
        { role: "assistant", content: "Gefunden!" },
      ])
    ).toBe(true);
    expect(looksLikeGroupRoomMessages([{ role: "user", content: "Hallo Mia" }, { role: "assistant", content: "Hi" }])).toBe(false);
    expect(looksLikeGroupRoomMessages([])).toBe(false);
  });

  it("leaves group sessions out of the chat list and the unread check", () => {
    expect(BACKGROUND_SESSION_SOURCES).toContain("bot_room");
    const picked = pickSessionForUnreadCheck([
      { id: "g", source: "bot_room", title: "Group: room-1", last_active: 200 },
      { id: "c", source: "gui", title: "Einkaufsliste", last_active: 100 },
    ] as never);
    expect(picked?.id).toBe("c");
  });
});
