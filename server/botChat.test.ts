import { describe, expect, it } from "vitest";
import { readCanonicalChatId } from "./botChat.js";

describe("canonical bot chat lookup", () => {
  it("only accepts known titles and safe profile names and passes the right db path", async () => {
    const seen: string[] = [];
    const query = async (db: string, title: string) => {
      seen.push(`${db.replace(/\\/g, "/")}|${title}`);
      return "local-abc123";
    };
    expect(await readCanonicalChatId("clara-it", "Bot Chat", { hermesHome: "/h", query })).toBe("local-abc123");
    expect(await readCanonicalChatId("default", "Privater Chat", { hermesHome: "/h", query })).toBe("local-abc123");
    expect(seen).toEqual(["/h/profiles/clara-it/state.db|Bot Chat", "/h/state.db|Privater Chat"]);
    expect(await readCanonicalChatId("../x", "Bot Chat", { hermesHome: "/h", query })).toBeNull();
    expect(await readCanonicalChatId("clara-it", "x' OR '1'='1", { hermesHome: "/h", query })).toBeNull();
    expect(seen).toHaveLength(2);
  });
});
