/**
 * Turns a Hermes routine schedule ("every 120m", cron "0 8 1 1,4,7,10 *", "once at 2026-12-24 05:00")
 * into plain German ("alle 2 Std.", "am 1. Jan, Apr, Jul, Okt um 8:00", "einmalig am 24.12.2026 um 5:00").
 * Anything it does not understand is returned unchanged.
 */

const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const DAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const DAY_PLURAL = ["sonntags", "montags", "dienstags", "mittwochs", "donnerstags", "freitags", "samstags"];

function minutesText(total: number): string {
  if (total % 1440 === 0) return total === 1440 ? "täglich" : `alle ${total / 1440} Tage`;
  if (total % 60 === 0) return total === 60 ? "stündlich" : `alle ${total / 60} Std.`;
  return total === 1 ? "jede Minute" : `alle ${total} Min.`;
}

function hhmm(h: number, m: number): string {
  return `${h}:${String(m).padStart(2, "0")}`;
}

/** "1,4,7,10" / "2-7" / "5" → list of numbers, or null for anything else (steps, names). */
function expand(field: string, min: number, max: number): number[] | null {
  const out: number[] = [];
  for (const part of field.split(",")) {
    const range = part.match(/^(\d+)-(\d+)$/);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (a > b || a < min || b > max) return null;
      for (let i = a; i <= b; i++) out.push(i);
    } else if (/^\d+$/.test(part)) {
      const n = Number(part);
      if (n < min || n > max) return null;
      out.push(n);
    } else {
      return null;
    }
  }
  return out;
}

function rangeOrList(field: string, nums: number[], names: (n: number) => string): string {
  const range = field.match(/^(\d+)-(\d+)$/);
  if (range && nums.length > 2) return `${names(nums[0])}–${names(nums[nums.length - 1])}`;
  return nums.map(names).join(", ");
}

function weekdayText(field: string): string | null {
  if (field === "*") return "";
  const days = expand(field.replace(/\b7\b/g, "0"), 0, 6);
  if (!days) return null;
  const set = [...new Set(days)].sort((a, b) => a - b);
  if (set.join(",") === "1,2,3,4,5") return "werktags";
  if (set.join(",") === "0,6") return "am Wochenende";
  if (set.length === 1) return DAY_PLURAL[set[0]];
  return rangeOrList(field, set, (d) => DAYS[d]);
}

function cronText(expr: string): string | null {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) return null;
  const [min, hour, dom, mon, dow] = f;

  // every N minutes, optionally only within some hours
  const minStep = min.match(/^\*\/(\d+)$/);
  if (minStep && dom === "*" && mon === "*" && dow === "*") {
    const every = minutesText(Number(minStep[1]));
    if (hour === "*") return every;
    const hours = hour.match(/^(\d+)-(\d+)$/);
    if (hours) return `${every} von ${hours[1]} bis ${Number(hours[2]) + 1} Uhr`;
    return null;
  }
  if (!/^\d+$/.test(min)) return null;
  const m = Number(min);

  // every N hours
  const hourStep = hour.match(/^\*\/(\d+)$/);
  if (hourStep && dom === "*" && mon === "*" && dow === "*") return minutesText(Number(hourStep[1]) * 60);

  const hours = expand(hour, 0, 23);
  if (!hours) return null;
  const time = `um ${hours.map((h) => hhmm(h, m)).join(" und ")}`;

  const days = weekdayText(dow);
  if (days === null) return null;

  if (dom === "*" && mon === "*") return days ? `${days} ${time}` : `täglich ${time}`;

  const doms = dom === "*" ? null : expand(dom, 1, 31);
  if (dom !== "*" && !doms) return null;
  const months = mon === "*" ? null : expand(mon, 1, 12);
  if (mon !== "*" && !months) return null;
  if (days) return null; // day of month AND weekday: rare, keep the original

  const dayPart = doms ? `am ${rangeOrList(dom, doms, (d) => `${d}.`)}` : "täglich";
  if (!months) return `monatlich ${dayPart} ${time}`;
  const monthPart = months.map((n) => MONTHS[n - 1]).join(", ");
  return `${dayPart} ${monthPart} ${time}`;
}

export function humanSchedule(raw: string | null | undefined): string {
  const text = (raw || "").trim();
  if (!text) return "Zeitplan nicht angegeben";

  const every = text.match(/^every\s+(\d+)\s*(m|min|minutes?|h|hours?|d|days?)$/i);
  if (every) {
    const n = Number(every[1]);
    const unit = every[2].toLowerCase()[0];
    return minutesText(unit === "h" ? n * 60 : unit === "d" ? n * 1440 : n);
  }

  const once = text.match(/^once at (\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/i);
  if (once) {
    const [, y, mo, d, h, mi] = once;
    return `einmalig am ${Number(d)}.${Number(mo)}.${y} um ${hhmm(Number(h), Number(mi))}`;
  }

  return cronText(text) ?? text;
}

// True for a routine that runs at least once an hour ("every 2m", cron "*/5 6-22 * * *", "0 * * * *").
export function runsConstantly(raw?: string | null): boolean {
  const text = (raw || "").trim();
  const every = text.match(/^every\s+(\d+)\s*(m|min|minutes?|h|hours?)$/i);
  if (every) return Number(every[1]) * (every[2].toLowerCase()[0] === "h" ? 60 : 1) <= 60;
  const cron = text.split(/\s+/);
  return cron.length === 5 && (cron[0].startsWith("*") || cron[1] === "*");
}
