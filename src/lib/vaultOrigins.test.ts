import { describe, expect, it } from "vitest";
import { parseShopOrigins } from "./vaultClient";

describe("shop origins for card and address", () => {
  it("adds the www and bare variants because Hermes matches origins exactly", () => {
    expect(parseShopOrigins("otto.de")).toEqual(["https://otto.de", "https://www.otto.de"]);
    expect(parseShopOrigins("https://www.mediamarkt.de/de/product/x")).toEqual([
      "https://www.mediamarkt.de",
      "https://mediamarkt.de",
    ]);
    expect(parseShopOrigins("shop.example.com")).toEqual(["https://shop.example.com"]);
  });

  it("takes several shops and ignores junk", () => {
    expect(parseShopOrigins("otto.de, zalando.de; nonsense, ")).toEqual([
      "https://otto.de",
      "https://www.otto.de",
      "https://zalando.de",
      "https://www.zalando.de",
    ]);
    expect(parseShopOrigins("")).toEqual([]);
    expect(parseShopOrigins("javascript:alert(1)")).toEqual([]);
  });
});
