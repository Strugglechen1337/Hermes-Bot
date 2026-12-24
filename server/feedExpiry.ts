import type { FeedItem } from "./feed.js";

/**
 * Cards carry no machine-readable date, but the bots write it on them ("SO · 27. DEZ", "2.–10. JAN", "BIS 4. JAN").
 * When in doubt a card stays: losing one that still matters would hurt more than one old card.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
/** A favourite notice (parcel, mail, warning) is out of date soon and leaves by itself. */
const LIKED_NOTICE_MS = 2 * DAY_MS;

const MONTHS = ["jan", "feb", "mär", "apr", "mai", "jun", "jul", "aug", "sep", "okt", "nov", "dez"];
const MONTH =
  "(jan(?:uar)?|feb(?:ruar)?|märz?|mrz|apr(?:il)?|mai|juni?|juli?|aug(?:ust)?|sept?(?:ember)?|okt(?:ober)?|nov(?:ember)?|dez(?:ember)?)(?![a-zäöüß])";
const DATE = `(\\d{1,2})\\.\\s*(?:${MONTH}\\.?|(\\d{1,2})\\.)\\s*(20\\d{2})?`;
/** Words in front of a date that say when something begins, not when it is over. */
const START_RE = /(?:^|[^a-zäöüß])(?:ab|seit|startet|start|beginnt|beginn|öffnet|eröffnet|erscheint)(?![a-zäöüß])[^\d]*$/;
const UNTIL_RE = new RegExp(`(?:^|[^a-zäöüß])bis\\s+(?:(?:zum|einschließlich|(?:mo|di|mi|do|fr|sa|so)[a-z]*\\.?)[\\s,·]+)*${DATE}`, "g");

const startOfDay = (ms: number, addDays = 0) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + addDays).getTime();
};

/** The day a match stands for. Without a year it is the one closest to the card itself. */
function toDay(match: RegExpMatchArray, createdAt: number): number | null {
  const day = Number(match[1]);
  const month = match[2] ? MONTHS.indexOf(match[2].replace("mrz", "mär").slice(0, 3)) : Number(match[3]) - 1;
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  const year = new Date(createdAt).getFullYear();
  const years = match[4] ? [Number(match[4])] : [year - 1, year, year + 1];
  return years
    .map((y) => new Date(y, month, day))
    .filter((d) => d.getMonth() === month)
    .map((d) => d.getTime())
    .sort((a, b) => Math.abs(a - createdAt) - Math.abs(b - createdAt))[0] ?? null;
}

/** The end of the last day a card is about, or null when it names none. */
export function feedEventEnd(item: FeedItem): number | null {
  const heads = [item.highlight?.badge, item.title, item.highlight?.title, item.highlight?.subtitle].map((t) => (t ?? "").toLowerCase());
  const days: (number | null)[] = [];
  let open = false;
  for (const text of heads) {
    for (const m of text.matchAll(new RegExp(DATE, "g"))) {
      if (START_RE.test(text.slice(0, m.index))) open = true;
      else days.push(toDay(m, item.createdAt));
    }
  }
  const untils = [...heads, item.body.toLowerCase()].flatMap((text) => [...text.matchAll(UNTIL_RE)].map((m) => toDay(m, item.createdAt)));
  days.push(...untils);

  // An idea "for today" is just as good tomorrow; an event today is not.
  if (item.category !== "idea" && !open && days.length === 0) {
    const [badge, title] = heads;
    if (/(?:^|[^a-zäöüß])heute(?![a-zäöüß])/.test(`${badge} | ${title}`)) days.push(startOfDay(item.createdAt));
    else if (/^morgen(?![a-zäöüß])/.test(badge) || /^morgen(?![a-zäöüß])/.test(title)) days.push(startOfDay(item.createdAt, 1));
    else if (item.category === "weekend" && !/jede/.test(badge)) {
      const today = new Date(item.createdAt).getDay();
      for (const m of badge.matchAll(/(?:^|[^a-zäöüß])(fr|sa|so)(?:eitag|mstag|nntag)?(?![a-zäöüß])/g)) {
        const target = { fr: 5, sa: 6, so: 0 }[m[1] as "fr" | "sa" | "so"];
        days.push(startOfDay(item.createdAt, (target - today + 7) % 7));
      }
    }
  }

  const last = Math.max(...days.filter((d): d is number => d !== null));
  // Only a past date: the card looks back at something, so the date says nothing about its end.
  if (!Number.isFinite(last) || last < startOfDay(item.createdAt)) return null;
  return startOfDay(last, 1);
}

/** Whether a card has outlived what it is about. Cards swiped away stay on file, so their title does not come back. */
export function isFeedItemOver(item: FeedItem, nowMs: number): boolean {
  if (item.dismissed) return false;
  const end = feedEventEnd(item);
  if (item.category === "alert" || item.category === "mail") {
    // Nobody has reacted yet: a warning must not disappear unseen.
    return Boolean(item.liked) && nowMs >= Math.max((item.likedAt ?? item.createdAt) + LIKED_NOTICE_MS, end ?? 0);
  }
  if (end !== null) return nowMs >= end;
  return Boolean(item.liked) && item.category === "calendar" && nowMs - (item.likedAt ?? item.createdAt) >= LIKED_NOTICE_MS;
}
