import { describe, expect, it } from "vitest";
import { repeatedPackageCards } from "./packageDedupe";
import type { DetectedPackageCard } from "./secretDetection";

const card = (status: string, order = "302-1", product = "5 GraviTrax BASE-Erweiterungen"): DetectedPackageCard => ({
  shop: "Amazon",
  product,
  status,
  carrier: "Amazon",
  orderNumber: order,
  progress: 2,
} as DetectedPackageCard);

describe("repeated package cards", () => {
  it("keeps only the newest mention of an unchanged shipment", () => {
    const hidden = repeatedPackageCards([[card("In Zustellung")], [], [card("In Zustellung")]]);
    expect([...hidden]).toEqual(["0:0"]);
  });

  it("shows a card again when the status changed or it is another shipment", () => {
    expect(repeatedPackageCards([[card("Versendet")], [card("In Zustellung")]]).size).toBe(0);
    expect(repeatedPackageCards([[card("In Zustellung", "A")], [card("In Zustellung", "B")]]).size).toBe(0);
  });

  it("keeps two items of one order apart but treats spelling variants of one item as the same", () => {
    const jumper = card("In Zustellung", "302-1", "GraviTrax Jumper und Catapult");
    expect(repeatedPackageCards([[jumper], [card("In Zustellung")]]).size).toBe(0);
    const variant = card("In Zustellung", "302-1", "5 GraviTrax BASE Erweiterungen");
    expect([...repeatedPackageCards([[card("In Zustellung")], [variant]])]).toEqual(["0:0"]);
  });
});
