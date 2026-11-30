import type { DetectedPackageCard } from "./secretDetection";

/**
 * What makes two package cards the same news: same shipment, same item, same status and date. One order can
 * hold several shipments without tracking numbers, so the item counts too; it is compared letters and digits
 * only, since bots write it slightly differently each run ("BASE-Erweiterungen" / "BASE Erweiterungen").
 */
export function packageCardKey(pkg: DetectedPackageCard): string {
  const shipment = pkg.trackingNumber || pkg.orderNumber || "";
  const item = pkg.product.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return [pkg.shop, shipment, item, pkg.status, pkg.eta || ""].map((s) => s.trim().toLowerCase()).join("|");
}

/**
 * Routines report the same unchanged shipment again on every run, so the chat showed one card per run.
 * Returns the cards to hide as "messageIndex:cardIndex": every card that appears again, unchanged, in a later
 * message. Only its newest mention keeps the card; a changed status is new news and shows again.
 */
export function repeatedPackageCards(cardsPerMessage: DetectedPackageCard[][]): Set<string> {
  const hidden = new Set<string>();
  const seenLater = new Set<string>();
  for (let i = cardsPerMessage.length - 1; i >= 0; i--) {
    const cards = cardsPerMessage[i];
    cards.forEach((pkg, p) => {
      const key = packageCardKey(pkg);
      if (seenLater.has(key)) hidden.add(`${i}:${p}`);
    });
    for (const pkg of cards) seenLater.add(packageCardKey(pkg));
  }
  return hidden;
}
