import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyFeedVerdict, capPreferences, handlePocketFeedRoute, isUnwantedTitle, likedTopics, loadFeedStore, publishFeedItem, saveFeedStore } from "./feed.js";

vi.mock("./push.js", async (original) => ({ ...(await original<object>()), verifyHermesSession: async () => true }));

describe("feed store", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("still takes in new cards when there are more favourites than the feed holds", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-feed-"));
    dirs.push(dir);
    const now = Date.now();
    const old = (n: number, liked: boolean) => ({
      id: `${liked ? "l" : "o"}${n}`, title: `Karte ${n}`, body: "x", category: "idea" as const, bot: "koch", liked, createdAt: now - 1000 - n,
    });
    const liked = Array.from({ length: 70 }, (_, n) => old(n, true));
    const open = Array.from({ length: 70 }, (_, n) => old(n, false));
    saveFeedStore({ items: [...liked, ...open], preferences: [], lastVisitedAt: 0 }, dir);
    const made = publishFeedItem({ title: "Ganz neu", body: "x" }, dir);
    expect(made.ok).toBe(true);
    const { items } = loadFeedStore(dir);
    expect(items[0].title).toBe("Ganz neu");
    expect(items.filter((it) => it.liked)).toHaveLength(70);
    expect(items.filter((it) => !it.liked)).toHaveLength(60);
  });

  it("publishes, deduplicates within 24h, sanitizes URLs, and persists likes/preferences", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-feed-"));
    dirs.push(dir);
    const now = 1_797_600_000_000;

    const first = publishFeedItem(
      {
        bot: "nova-chief",
        category: "weekend",
        title: "Verkaufsoffener Sonntag in Musterstadt",
        body: "Am Sonntag von 13 bis 18 Uhr mit Kunsthandwerkermarkt.",
        imageUrl: "javascript:alert(1)",
        sourceUrl: "https://example.org/markt",
        highlight: { badge: "SO · 20. DEZ", title: "13–18 Uhr", subtitle: "Innenstadt", tone: "accent" },
        actionLabel: "Termin eintragen",
        actionPrompt: "Trag bitte den verkaufsoffenen Sonntag ein.",
      },
      dir,
      now
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.item.imageUrl).toBeUndefined();
    expect(first.item.sourceUrl).toBe("https://example.org/markt");
    expect(first.item.highlight?.badge).toBe("SO · 20. DEZ");

    // Duplicate title within 24h returns existing item
    const dup = publishFeedItem(
      {
        bot: "lea-news",
        category: "weekend",
        title: "Verkaufsoffener Sonntag in Musterstadt!",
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

    const store = loadFeedStore(dir, now);
    expect(store.items).toHaveLength(1);
    store.preferences.push("Wochenendtipps");
    store.items[0].liked = true;
    saveFeedStore(store, dir);

    const reloaded = loadFeedStore(dir, now);
    expect(reloaded.preferences).toEqual(["Wochenendtipps"]);
    expect(reloaded.items[0].liked).toBe(true);
  });

  it("rejects empty title/body", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-feed-"));
    dirs.push(dir);
    const res = publishFeedItem({ title: "", body: "Hallo" }, dir);
    expect(res.ok).toBe(false);
  });

  it("keeps dismissed feed titles suppressed for 7 days so ×-ed cards do not return", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-feed-dismiss-"));
    dirs.push(dir);
    const now = 1_797_700_000_000;

    const created = publishFeedItem(
      { bot: "alpha", category: "idea", title: "Wochenendtipp Beispiel", body: "Erster Vorschlag." },
      dir,
      now
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const store = loadFeedStore(dir, now);
    store.items[0].dismissed = true;
    saveFeedStore(store, dir, now);

    // 3 days later (> 24h normal dedup window, < 7d retention): still suppressed
    const retryWithinWeek = publishFeedItem(
      { bot: "alpha", category: "idea", title: "Wochenendtipp Beispiel!", body: "Erneut vorgeschlagen." },
      dir,
      now + 3 * 24 * 3600_000
    );
    expect(retryWithinWeek.ok).toBe(true);
    if (retryWithinWeek.ok) {
      expect(retryWithinWeek.deduplicated).toBe(true);
      expect(retryWithinWeek.item.dismissed).toBe(true);
    }

    // 8 days later (> 7d retention): allowed again
    const retryAfterWeek = publishFeedItem(
      { bot: "alpha", category: "idea", title: "Wochenendtipp Beispiel", body: "Frische Woche." },
      dir,
      now + 8 * 24 * 3600_000
    );
    expect(retryAfterWeek.ok).toBe(true);
    if (retryAfterWeek.ok) {
      expect(retryAfterWeek.deduplicated).toBeUndefined();
      expect(retryAfterWeek.item.dismissed).toBe(false);
    }
  });

  it("never drops favourites when the feed is full", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-feed-"));
    dirs.push(dir);
    const now = Date.now();
    const item = (n: number, liked: boolean) => ({
      id: `i${n}`, title: `Karte ${n}`, body: "x", category: "idea", createdAt: now - n * 1000, liked,
    });
    const items = Array.from({ length: 80 }, (_, n) => item(n, n >= 75)) as never[];
    saveFeedStore({ items, preferences: [], lastVisitedAt: 0 }, dir);
    const saved = loadFeedStore(dir).items;
    // The favourites come on top of the 60 other cards.
    expect(saved.filter((it) => !it.liked)).toHaveLength(60);
    expect(saved.filter((it) => it.liked)).toHaveLength(5);
  });

  it("turns a swipe into a clear state and lets every swipe be undone", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-feed-"));
    dirs.push(dir);
    const made = publishFeedItem({ category: "idea", title: "Kürbissuppe kochen", body: "Rezept" }, dir);
    if (!made.ok) throw new Error(made.error);
    const id = made.item.id;
    const store = loadFeedStore(dir);
    store.preferences = ["Garten im Winter"];

    applyFeedVerdict(store, id, "less");
    expect(store.items[0]).toMatchObject({ dismissed: true, liked: false, kept: false });
    expect(store.preferences).toEqual(["Weniger: Kürbissuppe kochen", "Garten im Winter"]);

    applyFeedVerdict(store, id, "none");
    expect(store.items[0]).toMatchObject({ dismissed: false, liked: false, kept: false });
    expect(store.preferences).toEqual(["Garten im Winter"]);

    applyFeedVerdict(store, id, "keep");
    expect(store.items[0]).toMatchObject({ kept: true, dismissed: false });
    applyFeedVerdict(store, id, "like");
    expect(store.items[0]).toMatchObject({ liked: true, kept: false });
    // Tidying up a favourite is no opinion about its topic.
    applyFeedVerdict(store, id, "remove");
    expect(store.items[0]).toMatchObject({ liked: false, dismissed: true });
    expect(store.preferences).toEqual(["Garten im Winter"]);
    expect(applyFeedVerdict(store, "gibt-es-nicht", "like")).toBeNull();

    // A parcel notice that is done must not teach the bots to keep quiet about parcels.
    store.items[0].category = "alert";
    applyFeedVerdict(store, id, "less");
    expect(store.items[0].dismissed).toBe(true);
    expect(store.preferences).toEqual(["Garten im Winter"]);
  });

  it("lets favourite notices leave after two days, but keeps favourite tips", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-feed-"));
    dirs.push(dir);
    const day = 24 * 3600_000;
    const now = Date.now();
    const cards = ["alert", "calendar", "mail", "idea", "local", "weekend", "deal"].map((category, n) => ({
      id: category, title: `Karte ${n}`, body: "x", category, bot: "koch", createdAt: now - 3 * day,
    }));
    const store = { items: cards as never[], preferences: [], lastVisitedAt: 0 } as Parameters<typeof saveFeedStore>[0];
    for (const c of cards) applyFeedVerdict(store, c.id, "like");
    saveFeedStore(store, dir);
    const ids = (at: number) => loadFeedStore(dir, at).items.map((it) => it.id).sort();

    // The two days count from the swipe, so an older card does not vanish at once and can be undone.
    expect(ids(now + day)).toHaveLength(7);
    expect(ids(now + 2 * day + 60_000)).toEqual(["deal", "idea", "local", "weekend"]);
    expect(likedTopics(store.items)).toEqual(["Karte 3", "Karte 4", "Karte 5", "Karte 6"]);

    // Liking it again does not extend the time; favourites from older versions count from their own date.
    const since = store.items[0].likedAt;
    applyFeedVerdict(store, "alert", "like");
    expect(store.items[0].likedAt).toBe(since);
    delete store.items[0].likedAt;
    applyFeedVerdict(store, "calendar", "none");
    expect(store.items[1].likedAt).toBeUndefined();
    saveFeedStore({ ...store, items: [{ ...store.items[0], createdAt: now - 1 * day }, { ...store.items[1], createdAt: now - 3 * day }] }, dir);
    expect(ids(now)).toEqual(["alert", "calendar"]);
    // An undecided notice is not touched: nobody has seen it yet.
    expect(ids(now + day + 60_000)).toEqual(["calendar"]);
  });

  it("does not take a topic back in that was swiped away, but always lets appointments and warnings through", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-feed-"));
    dirs.push(dir);
    saveFeedStore({ items: [], preferences: ["Weniger: Kürbissuppe kochen am Sonntag"], lastVisitedAt: 0 }, dir);
    expect(publishFeedItem({ category: "idea", title: "Heute Kürbissuppe selbst kochen", body: "x" }, dir)).toEqual({ ok: false, error: "unwanted_topic" });
    expect(publishFeedItem({ category: "calendar", title: "Kürbissuppe kochen", body: "x" }, dir).ok).toBe(true);
    expect(publishFeedItem({ category: "idea", title: "Apfelkuchen backen", body: "x" }, dir).ok).toBe(true);
    // One shared word, or only the same weekday, is not the same topic.
    expect(isUnwantedTitle("Ausflug am Samstag", ["Weniger: Flohmarkt am Samstag"])).toBe(false);
    expect(isUnwantedTitle("Kürbis aushöhlen", ["Weniger: Kürbis pflanzen"])).toBe(false);
    expect(isUnwantedTitle("Lokale Konzerte", ["Weniger: Lokal", "Lokale Konzerte"])).toBe(false);
  });

  it("does not take the same tip twice within a week, but never holds back a notice", () => {
    const now = Date.now();
    const day = 24 * 3600_000;
    for (const verdict of ["none", "like", "keep", "remove"] as const) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-feed-"));
      dirs.push(dir);
      const first = publishFeedItem({ category: "idea", title: "Zum Jahreswechsel Zählerstände festhalten", body: "x" }, dir, now);
      if (!first.ok) throw new Error(first.error);
      const store = loadFeedStore(dir);
      applyFeedVerdict(store, first.item.id, verdict);
      saveFeedStore(store, dir);
      const again = { title: "Zählerstände am Jahreswechsel sauber festhalten", body: "x" };
      expect(publishFeedItem({ ...again, category: "local" }, dir, now + day)).toEqual({ ok: false, error: "repeated_topic" });
      expect(publishFeedItem({ ...again, category: "alert" }, dir, now + day).ok).toBe(true);
      expect(publishFeedItem({ category: "idea", title: "Vorsätze zum Jahreswechsel notieren", body: "x" }, dir, now + day).ok).toBe(true);
      expect(publishFeedItem({ ...again, category: "idea" }, dir, now + 8 * day).ok).toBe(true);
    }
    // Parcel after parcel, and a tip that only resembles a notice.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-feed-"));
    dirs.push(dir);
    expect(publishFeedItem({ category: "alert", title: "Zwei Pakete für heute angekündigt", body: "x" }, dir, now).ok).toBe(true);
    expect(publishFeedItem({ category: "alert", title: "Drei Pakete für heute angekündigt", body: "x" }, dir, now + day).ok).toBe(true);
    expect(publishFeedItem({ category: "idea", title: "Pakete angekündigt: Ablageort festlegen", body: "x" }, dir, now + day).ok).toBe(true);
  });

  it("never lets unwanted topics push out wishes", () => {
    const less = Array.from({ length: 30 }, (_, n) => `Weniger: Thema ${n}`);
    const capped = capPreferences([...less, "Garten", "Konzerte"]);
    expect(capped).toHaveLength(22);
    expect(capped.slice(-2)).toEqual(["Garten", "Konzerte"]);
    expect(capped[0]).toBe("Weniger: Thema 0");
  });

  it("saves a swipe over the API and answers a bot that offers a rejected topic again", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-feed-"));
    dirs.push(dir);
    vi.stubEnv("PUSH_DATA_DIR", dir);
    const server = http.createServer((req, res) => {
      void handlePocketFeedRoute(req, res, {} as never, new URL(req.url || "/", "http://127.0.0.1"));
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const call = async (method: string, body?: object, extra: Record<string, string> = {}) => {
      const res = await fetch(`${base}/api/pocket/feed`, {
        method,
        headers: { "Content-Type": "application/json", Origin: base, ...extra },
        body: body && JSON.stringify(body),
      });
      return { status: res.status, data: (await res.json()) as { items?: unknown[]; preferences?: string[] } };
    };
    try {
      const made = publishFeedItem({ category: "idea", title: "Kürbissuppe kochen", body: "Rezept" });
      if (!made.ok) throw new Error(made.error);
      const id = made.item.id;
      expect((await call("PATCH", { id, verdict: "quatsch" })).status).toBe(400);
      expect((await call("PATCH", { id: "fehlt", verdict: "like" })).status).toBe(404);
      const less = await call("PATCH", { id, verdict: "less" });
      expect(less.data.preferences).toEqual(["Weniger: Kürbissuppe kochen"]);
      expect((await call("GET")).data.items).toEqual([]);

      const again = await call(
        "POST",
        { category: "idea", title: "Kürbissuppe selbst kochen", body: "x" },
        { "X-Pocket-Push-Token": fs.readFileSync(path.join(dir, "bot-push-token"), "utf8").trim() }
      );
      expect(again).toMatchObject({ status: 200, data: { ok: true, skipped: true } });
      expect((await call("GET")).data.items).toEqual([]);

      const token = { "X-Pocket-Push-Token": fs.readFileSync(path.join(dir, "bot-push-token"), "utf8").trim() };
      expect((await call("POST", { category: "idea", title: "Garten winterfest machen", body: "x" }, token)).data).not.toHaveProperty("skipped");
      expect(await call("POST", { category: "idea", title: "Den Garten jetzt winterfest machen", body: "x" }, token)).toMatchObject({ status: 200, data: { skipped: true } });
      expect((await call("GET")).data.items).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
      await new Promise((done) => server.close(done));
    }
  });
});
