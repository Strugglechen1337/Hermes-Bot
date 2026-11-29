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
    expect(parseLinkItem("Kein Link am Anfang [x](https://a.b)")).toBeNull();
    expect(parseLinkItem("[x](javascript:alert(1))")).toBeNull();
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
