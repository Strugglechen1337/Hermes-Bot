import { describe, expect, it } from "vitest";
import { chatTailSql, readCanonicalChatId, readChatTail, rotateCanonicalChatTitle } from "./botChat.js";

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

describe("chat tail for the unread check", () => {
  it("asks for the first user message plus the newest messages, capped, with quotes escaped", () => {
    const sql = chatTailSql("local-abc", 12);
    expect(sql).toContain("role='user' ORDER BY id LIMIT 1");
    expect(sql).toContain("ORDER BY id DESC LIMIT 12");
    expect(chatTailSql("x", 999)).toContain("LIMIT 50");
    expect(chatTailSql("a'b", 5)).toContain("session_id='a''b'");
  });

  it("refuses unsafe profile names and session ids before touching the store", async () => {
    expect(await readChatTail("../etc", "local-1")).toBeNull();
    expect(await readChatTail("mika", "x' OR 1=1 --")).toBeNull();
  });
});

describe("canonical title rotation", () => {
  it("rejects invalid profiles, unknown canonical titles, unsafe session ids, and colliding archive titles", async () => {
    expect(await rotateCanonicalChatTitle("../bad", "Bot Chat", "local-1", "Archiv")).toBe(false);
    expect(await rotateCanonicalChatTitle("mika", "Not Canonical", "local-1", "Archiv")).toBe(false);
    expect(await rotateCanonicalChatTitle("mika", "Bot Chat", "bad id; DROP TABLE", "Archiv")).toBe(false);
    expect(await rotateCanonicalChatTitle("mika", "Bot Chat", "local-1", "Bot Chat")).toBe(false);
    expect(await rotateCanonicalChatTitle("mika", "Bot Chat", "local-1", "   ")).toBe(false);
  });
});
