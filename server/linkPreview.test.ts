import { describe, expect, it } from "vitest";
import { fetchLinkPreview, isPrivateAddress, parsePreview } from "./linkPreview.js";

describe("link preview", () => {
  it("refuses private and special addresses (including hex IPv4-mapped IPv6)", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "192.168.1.10",
      "172.20.0.1",
      "169.254.169.254",
      "100.64.1.1",
      "::1",
      "fd00::1",
      "fe90::1",
      "ff02::1",
      "::ffff:10.0.0.1",
      "::ffff:7f00:1",
      "::ffff:c0a8:101",
      "::ffff:6440:1",
    ]) {
      expect(isPrivateAddress(ip)).toBe(true);
    }
    expect(isPrivateAddress("93.184.216.34")).toBe(false);
    expect(isPrivateAddress("2606:4700::1111")).toBe(false);
    expect(isPrivateAddress("::ffff:5db8:d822")).toBe(false);
  });

  it("never fetches local or non-http targets", async () => {
    expect((await fetchLinkPreview("http://127.0.0.1:9135/"))?.image).toBeNull();
    expect((await fetchLinkPreview("http://localhost/x"))?.title).toBeNull();
    expect((await fetchLinkPreview("file:///etc/passwd"))?.image).toBeNull();
    expect(await fetchLinkPreview("not a url")).toBeNull();
  });

  it("reads picture and title from meta tags, resolving relative paths", () => {
    const html = `<html><head><title>Fallback</title>
      <meta property="og:image" content="/img/a.jpg?x=1&amp;y=2">
      <meta content='Schönes &quot;Babydoll&quot;' property='og:title'>
      <meta property="og:site_name" content="Shop"></head></html>`;
    expect(parsePreview(html, "https://shop.example/p/1")).toEqual({
      image: "https://shop.example/img/a.jpg?x=1&y=2",
      title: 'Schönes "Babydoll"',
      site: "Shop",
    });
    expect(parsePreview("<title>Nur Titel</title>", "https://a.b/").title).toBe("Nur Titel");
    expect(parsePreview('<meta property="og:image" content="javascript:alert(1)">', "https://a.b/").image).toBeNull();
  });
});
