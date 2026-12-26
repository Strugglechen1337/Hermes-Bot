/** Words that say a shipment has arrived. "Eingeliefert" (handed in at the sender's end) must not count. */
const ARRIVED_RE = /zugestellt|(?:^|[^a-zäöüß])(?:aus)?geliefert|delivered|abgeholt|empfangen/i;

/** In front of such a word: it is still to come, or it did not work. */
const NOT_YET_RE =
  /\b(?:wird|werden|soll|sollte|kann|könnte|konnte|nicht|noch|teilweise|voraussichtlich|geplant|bereit|will|to be|not|partially)\b|\bun$/i;
/** The parcel service picked it up from the sender. */
const SENDER_RE = /\b(?:absender|versender|händler|verkäufer|shop)\b/i;
/** Only the announcement was received, not the parcel. */
const ANNOUNCED_RE = /(?:daten|information|informationen|avis|auftrag)\b/i;

/**
 * True only when the parcel really is there. "Wird morgen zugestellt", "Konnte nicht zugestellt werden",
 * "Noch nicht abgeholt" and "Sendungsdaten empfangen" are all still on their way.
 */
export function isDeliveredStatus(status: string): boolean {
  const hit = ARRIVED_RE.exec(status);
  if (!hit) return false;
  const before = status.slice(0, hit.index);
  if (NOT_YET_RE.test(before)) return false;
  if (/abgeholt/i.test(hit[0]) && SENDER_RE.test(status)) return false;
  return !(/empfangen/i.test(hit[0]) && ANNOUNCED_RE.test(before));
}

/** A cancelled order never arrives, so it does not belong to the parcels on their way. */
export function isCancelledStatus(status: string): boolean {
  return /\b(?:storniert|annulliert|cancell?ed)\b/i.test(status) && !/\b(?:nicht|teilweise|not|partially)\b/i.test(status);
}
