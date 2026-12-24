import { describe, expect, it } from "vitest";
import type { FeedCategory, FeedItem } from "./feed.js";
import { feedEventEnd, isFeedItemOver } from "./feedExpiry.js";

const DAY = 24 * 3600_000;
/** Wednesday, 23 December 2026, 06:17 */
const created = new Date(2026, 11, 23, 6, 17).getTime();
const card = (category: FeedCategory, badge: string, title = "Beispiel", more: Partial<FeedItem> = {}, sub = ""): FeedItem => ({
  id: "x", bot: "koch", category, title, body: "Text", createdAt: created, highlight: { badge, title: "Ort", subtitle: sub }, ...more,
});
/** Last day the card is shown, as "31.12.2026". */
const lastDay = (item: FeedItem) => {
  const end = feedEventEnd(item);
  if (end === null) return null;
  const d = new Date(end - 1);
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
};

describe("feed expiry", () => {
  it.each([
    ["SO · 27. DEZ · 15 UHR", "27.12.2026"],
    ["26.–30. DEZ", "30.12.2026"],
    ["2.–10. JAN", "10.1.2027"],
    ["24. + 31. DEZ", "31.12.2026"],
    ["28. DEZ – 3. JAN", "3.1.2027"],
    ["BIS 14. FEB 2027", "14.2.2027"],
    ["BIS MI. · 23. DEZ", "23.12.2026"],
    ["SO · 27. DEZ · AB 10 UHR", "27.12.2026"],
    ["27.12. · 15:30 UHR", "27.12.2026"],
    ["5. MÄRZ", "5.3.2027"],
    ["SA + SO · 12–16 UHR", "27.12.2026"],
    ["HEUTE · 18 UHR", "23.12.2026"],
    ["MORGEN · 09:30", "24.12.2026"],
    ["AKTUELL", null],
    ["FEIERTAGE", null],
    ["WOCHENENDE", null],
    ["JEDEN SA", null],
    ["SEIT 19. DEZ", null],
    ["31. FEB", null],
    ["AB 27. DEZ", null],
    ["19. DEZ", null],
  ])("reads %s", (badge, expected) => {
    expect(lastDay(card("weekend", badge))).toBe(expected);
  });

  it("takes the end from the text when the badge only names the start", () => {
    expect(lastDay(card("local", "AB SO. · 27. DEZ", "Abgabe startet am 27. Dezember", {}, "Bis 15. Januar"))).toBe("15.1.2027");
    expect(lastDay(card("weekend", "WOCHENENDE", "Eislaufen", { body: "Die Eisbahn läuft noch bis zum 17. Januar." }))).toBe("17.1.2027");
    expect(lastDay(card("idea", "JAHRESENDE", "Abgänge am 31. Dezember prüfen"))).toBe("31.12.2026");
    // Dates in the running text are only taken when they clearly say "until".
    expect(lastDay(card("local", "INFO", "Eisbahn", { body: "Am 25. Dezember geschlossen, Kinder bis 17 Jahre frei." }))).toBeNull();
  });

  it("does not throw away an idea just because it says today", () => {
    expect(lastDay(card("idea", "HEUTE", "Heute Kürbissuppe kochen"))).toBeNull();
    expect(lastDay(card("local", "INFO", "Guten Morgen Musterstadt"))).toBeNull();
  });

  it("removes a card after its day, whether it is a favourite, left in or undecided", () => {
    const inEvening = new Date(2026, 11, 26, 23, 59).getTime();
    const nextDay = new Date(2026, 11, 27, 0, 0).getTime();
    for (const state of [{}, { liked: true }, { kept: true }]) {
      const item = card("weekend", "SA · 26. DEZ · 11 UHR", "Krippenspiel", state);
      expect(isFeedItemOver(item, inEvening)).toBe(false);
      expect(isFeedItemOver(item, nextDay)).toBe(true);
    }
    // Swiped away: stays on file so the same title is not offered again.
    expect(isFeedItemOver(card("weekend", "SA · 26. DEZ", "Krippenspiel", { dismissed: true }), nextDay)).toBe(false);
    expect(isFeedItemOver(card("idea", "KURZER CHECK", "Verträge prüfen", { liked: true }), created + 300 * DAY)).toBe(false);
  });

  it("never lets an unseen warning disappear and keeps a favourite notice until its date", () => {
    const warning = card("alert", "HEUTE · PRÜFEN", "Unbekannter Login");
    expect(isFeedItemOver(warning, created + 5 * DAY)).toBe(false);
    const liked = { liked: true, likedAt: created };
    expect(isFeedItemOver({ ...warning, ...liked }, created + 1.9 * DAY)).toBe(false);
    expect(isFeedItemOver({ ...warning, ...liked }, created + 2 * DAY)).toBe(true);
    expect(isFeedItemOver(card("alert", "BIS 31. DEZ", "Frist", liked), created + 5 * DAY)).toBe(false);
    // An appointment next week must not leave after two days.
    const appointment = card("calendar", "DI · 29. DEZ · 09:30", "Zahnarzt", liked);
    expect(isFeedItemOver(appointment, created + 5 * DAY)).toBe(false);
    expect(isFeedItemOver(appointment, created + 7 * DAY)).toBe(true);
    expect(isFeedItemOver(card("calendar", "INFO", "Kalender", liked), created + 2 * DAY)).toBe(true);
  });
});
