import { describe, expect, it } from "vitest";
import { cleanTextForSpeech, splitSpeechChunks } from "./tts";

describe("read-aloud text", () => {
  it("drops cards, media paths, links and markdown", () => {
    expect(cleanTextForSpeech("**Hallo** [DEAL_CARD:x] [hier](https://a.de) MEDIA:/tmp/a.png ok")).toBe("Hallo hier ok");
    expect(cleanTextForSpeech("Fertig. [CHECKLIST: Einkauf | [x] Milch | [ ] Brot] Bis dann")).toBe("Fertig. Bis dann");
  });

  it("starts with a short piece and keeps every word", () => {
    const text = Array.from({ length: 30 }, (_, i) => `Das ist Satz Nummer ${i + 1} mit etwas Inhalt.`).join(" ");
    const chunks = splitSpeechChunks(text);
    expect(chunks[0].length).toBeLessThanOrEqual(220);
    for (const c of chunks.slice(1)) expect(c.length).toBeLessThanOrEqual(700);
    expect(chunks.join(" ").replace(/\s+/g, " ")).toBe(text);
  });

  it("cuts a sentence without a full stop at a space", () => {
    const chunks = splitSpeechChunks("wort ".repeat(100).trim());
    expect(chunks.every((c) => c.length <= 700 && !c.startsWith(" "))).toBe(true);
    expect(chunks.join(" ").split(" ")).toHaveLength(100);
  });
});
