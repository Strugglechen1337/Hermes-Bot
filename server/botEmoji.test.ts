import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { botPushEmoji, withBotEmoji } from "./botEmoji.js";
import { findBotAvatarFile } from "./push.js";

describe("bot avatar for the push icon", () => {
  it("finds the picture of a bot and of the main bot, and refuses odd names", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "hp-avatar-"));
    fs.mkdirSync(path.join(home, "profiles", "mia", "assets"), { recursive: true });
    fs.writeFileSync(path.join(home, "profiles", "mia", "assets", "avatar.png"), "x");
    fs.mkdirSync(path.join(home, "assets"));
    fs.writeFileSync(path.join(home, "assets", "avatar.jpg"), "x");
    expect(findBotAvatarFile("mia", home)).toBe(path.join(home, "profiles", "mia", "assets", "avatar.png"));
    expect(findBotAvatarFile("default", home)).toBe(path.join(home, "assets", "avatar.jpg"));
    expect(findBotAvatarFile("nina", home)).toBeNull();
    expect(findBotAvatarFile("../mia", home)).toBeNull();
  });
});

describe("bot push emoji", () => {
  it("picks an emoji from the bot's role", () => {
    expect(botPushEmoji("mia-einkauf")).toBe("🛒");
    expect(botPushEmoji("nina-recherche")).toBe("🔎");
    expect(botPushEmoji("lena-kalender")).toBe("📅");
    expect(botPushEmoji("clara-it")).toBe("🛠️");
    expect(botPushEmoji("default")).toBe("🪽");
  });

  it("gives a bot without role word a stable emoji", () => {
    expect(botPushEmoji("emma")).toBe(botPushEmoji("emma"));
    expect(botPushEmoji("emma")).not.toBe("");
    expect(botPushEmoji("")).toBe("");
  });

  it("puts the emoji in front of the title once", () => {
    expect(withBotEmoji("Mia", "mia-einkauf")).toBe("🛒 Mia");
    expect(withBotEmoji("🛒 Mia", "mia-einkauf")).toBe("🛒 Mia");
    expect(withBotEmoji("Hermes", "")).toBe("Hermes");
  });
});
