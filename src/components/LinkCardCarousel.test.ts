import { describe, expect, it } from "vitest";
import { parseLinkItem, parseLinkList } from "./LinkCardCarousel";

describe("link card lists", () => {
  it("splits link, note and price", () => {
    expect(parseLinkItem("[Babydoll mit Spitze](https://shop.de/p/1) – romantisch; ab 19,99 € lieferbar")).toEqual({
      title: "Babydoll mit Spitze",
      href: "https://shop.de/p/1",
      note: "romantisch; ab 19,99 € lieferbar",
      price: "19,99 €",
    });
    expect(parseLinkItem("**[Titel](https://a.b/x)** Nur Text")?.note).toBe("Nur Text");
    expect(parseLinkItem("[x](javascript:alert(1))")).toBeNull();
    expect(parseLinkItem("Kein Link im Text")).toBeNull();
  });

  it("turns a list into cards only when every item starts with a link", () => {
    const ok = ["[A](https://a.de/1) – elegant und weich fallend, in vielen Größen", "[B](https://b.de/2) – romantisch und verspielt, ab 19,99 €"];
    expect(parseLinkList(ok)?.length).toBe(2);
    expect(parseLinkList([ok[0]])).toBeNull();
    expect(parseLinkList([...ok, "nur Text"])).toBeNull();
    expect(parseLinkList(["**[Alza](https://a.de/x):** 238,89 €", "**[MM](https://m.de/y): 244,99 €**"])).toBeNull();
  });
});

describe("suggestion first", () => {
  const prose =
    "Diese drei:\n\n" +
    "1. [Rosa Babydoll](https://shop.de/a) – kurz und weit schwingend, mit Spitze. 34,95 €\n\n" +
    "1. [Tüll-Babydoll](https://shop.de/b) – elegant mit zartem Tüll und Trägern. 52,00 €\n\n" +
    "Hinweis: Größe prüfen.";
  it("detects a card list across blank lines and ignores plain text", async () => {
    const { containsLinkCardList } = await import("./LinkCardCarousel");
    expect(containsLinkCardList(prose)).toBe(true);
    expect(containsLinkCardList("Nur Text\n- eins\n- zwei")).toBe(false);
    expect(containsLinkCardList("- **[Alza](https://a.de/x):** 238,89 €\n- **[MM](https://m.de/y): 244,99 €**")).toBe(false);
  });
});

describe("link on its own line under the result", () => {
  it("takes the bold title and the note, and finds the link below", () => {
    const item =
      "**Schwarzes Negligé mit Glanzeffekt** – mein Favorit für dich ✨ **19,99 €**, Größen 52/54 und 56/58 gelistet.\n[Bei bonprix ansehen](https://www.bonprix.de/produkt/x/)";
    expect(parseLinkItem(item)).toEqual({
      title: "Schwarzes Negligé mit Glanzeffekt",
      href: "https://www.bonprix.de/produkt/x/",
      note: "mein Favorit für dich ✨ **19,99 €**, Größen 52/54 und 56/58 gelistet.",
      price: "19,99 €",
    });
  });

  it("shows three such results as cards, also when the link line is indented under a bullet", async () => {
    const { containsLinkCardList } = await import("./LinkCardCarousel");
    const text =
      "Oh ja! Drei Stücke:\n\n" +
      "- **Negligé A** – mein Favorit für dich, 19,99 €, Größen 52/54 gelistet.\n  [Bei bonprix ansehen](https://bonprix.de/a)\n" +
      "- **Negligé B** – schlicht und feminin, 20,99 €, Größen 52/54 gelistet.\n  [Bei bonprix ansehen](https://bonprix.de/b)\n";
    expect(containsLinkCardList(text)).toBe(true);
  });
});
