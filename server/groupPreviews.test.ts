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

  it("makes one clean line out of a bot message", () => {
    expect(previewLine("assistant", "Cronjob Response: Briefing\n(job_id: a1)\n-----\n\n**Heute** [Link](https://x.de)")).toBe("Heute Link");
    expect(previewLine("user", "Hi")).toBe("Du: Hi");
    expect(previewLine("assistant", "[REACT: 👍]")).toBe("");
  });
});
