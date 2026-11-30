import { describe, expect, it } from "vitest";
import { previewsFromRows } from "./groupPreviews.js";
import { previewLine } from "./botChat.js";

const ev = (room: string, actor: object, text: string, at = 1000) => ({
  room_id: room,
  kind: "message",
  actor_json: JSON.stringify(actor),
  payload_json: JSON.stringify({ text }),
  created_at: at,
});

describe("group list previews", () => {
  it("takes the newest visible message per room and names the sender", () => {
    const rows = [
      ev("r1", { kind: "agent", profile: "mia-einkauf" }, "[SILENT]"),
      ev("r1", { kind: "agent", profile: "nina-recherche" }, "[REACT: 👍]"),
      ev("r1", { kind: "user" }, "[REAKTION] 👍 auf …"),
      ev("r1", { kind: "agent", profile: "mia-einkauf" }, "**Gefunden:** Toast im Angebot"),
      ev("r1", { kind: "user" }, "älter"),
      ev("r2", { kind: "user" }, "Hallo ihr zwei"),
    ];
    expect(previewsFromRows(rows)).toEqual({
      r1: { text: "Mia: Gefunden: Toast im Angebot", at: 1000 },
      r2: { text: "Du: Hallo ihr zwei", at: 1000 },
    });
  });

  it("reads the newer event kinds and skips activity and turn bookkeeping", () => {
    const row = (kind: string, actor: object, text: string) => ({ ...ev("r1", actor, text), kind });
    const rows = [
      row("room.activity", { kind: "member" }, "tippt"),
      row("turn.settled", { kind: "member" }, "fertig"),
      row("message.member", { kind: "member", display_name: "Mia", profile: "mia-einkauf" }, "Angebot gefunden"),
      row("message.user", { kind: "user" }, "Sucht mal"),
    ];
    expect(previewsFromRows(rows).r1.text).toBe("Mia: Angebot gefunden");
    expect(previewsFromRows(rows.slice(3)).r1.text).toBe("Du: Sucht mal");
  });

  it("makes one clean line out of a bot message", () => {
    expect(previewLine("assistant", "Cronjob Response: Briefing\n(job_id: a1)\n-----\n\n**Heute** [Link](https://x.de)")).toBe("Heute Link");
    expect(previewLine("user", "Hi")).toBe("Du: Hi");
    expect(previewLine("assistant", "[REACT: 👍]")).toBe("");
  });
});
