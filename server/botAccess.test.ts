import { describe, expect, it } from "vitest";
import { servicesFromEnv } from "./botAccess.js";

describe("bot access from .env names", () => {
  it("lists services of filled-in entries only, never values", () => {
    const env = [
      "# comment",
      "EMAIL_ADDRESS=a@b.c",
      "EMAIL_PASSWORD=secret",
      "GMAIL_IMAP_APP_PASSWORD=xyz",
      "PAPERLESS_URL=http://127.0.0.1:8010",
      "PAPERLESS_TOKEN='abc'",
      "HASS_TOKEN=",
      "BRAVE_SEARCH_API_KEY=k",
      "TERMINAL_TIMEOUT=60",
    ].join("\n");
    const out = servicesFromEnv(env);
    expect(out).toEqual(["Brave-Suche", "E-Mail-Postfach", "Gmail", "Paperless"]);
    expect(out.join(" ")).not.toMatch(/secret|abc|xyz/);
  });
});
