import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadFeedStore, publishFeedItem, saveFeedStore } from "./feed.js";

describe("feed store", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("publishes, deduplicates within 24h, sanitizes URLs, and persists likes/preferences", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-feed-"));
    dirs.push(dir);
    const now = 1_797_600_000_000;

    const first = publishFeedItem(
      {
        bot: "nova-chief",
        category: "weekend",
        title: "Verkaufsoffener Sonntag in Lage",
        body: "Am Sonntag von 13 bis 18 Uhr mit Kunsthandwerkermarkt.",
        imageUrl: "javascript:alert(1)",
        sourceUrl: "https://example.org/lage",
        highlight: { badge: "SO · 20. DEZ", title: "13–18 Uhr", subtitle: "Innenstadt Lage", tone: "accent" },
        actionLabel: "Termin eintragen",
        actionPrompt: "Trag bitte den verkaufsoffenen Sonntag ein.",
      },
      dir,
      now
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.item.imageUrl).toBeUndefined();
    expect(first.item.sourceUrl).toBe("https://example.org/lage");
    expect(first.item.highlight?.badge).toBe("SO · 20. DEZ");

    // Duplicate title within 24h returns existing item
    const dup = publishFeedItem(
      {
        bot: "lea-news",
        category: "weekend",
        title: "Verkaufsoffener Sonntag in Lage!",
        body: "Duplikat",
      },
      dir,
      now + 3600_000
    );
    expect(dup.ok).toBe(true);
    if (dup.ok) {
      expect(dup.deduplicated).toBe(true);
      expect(dup.item.id).toBe(first.item.id);
    }

    const store = loadFeedStore(dir);
    expect(store.items).toHaveLength(1);
    store.preferences.push("Wochenendtipps OWL");
    store.items[0].liked = true;
    saveFeedStore(store, dir);

    const reloaded = loadFeedStore(dir);
    expect(reloaded.preferences).toEqual(["Wochenendtipps OWL"]);
    expect(reloaded.items[0].liked).toBe(true);
  });

  it("rejects empty title/body", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-feed-"));
    dirs.push(dir);
    const res = publishFeedItem({ title: "", body: "Hallo" }, dir);
    expect(res.ok).toBe(false);
  });
});
