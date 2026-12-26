import { describe, expect, it } from "vitest";
import { isCancelledStatus, isDeliveredStatus } from "../../shared/packages";
import { inferPackageProgress } from "./secretDetection";

describe("package status", () => {
  it.each([
    "Zugestellt",
    "Heute Morgen zugestellt",
    "Bereits zugestellt",
    "Zugestellt an Nachbar",
    "Zugestellt, nicht persönlich angetroffen",
    "Geliefert",
    "Paket ausgeliefert",
    "Abgeholt",
    "Vom Kunden abgeholt",
    "Empfangen",
    "Delivered",
  ])("counts as arrived: %s", (status) => {
    expect(isDeliveredStatus(status)).toBe(true);
    expect(inferPackageProgress(status)).toBe(100);
  });

  it.each([
    "Wird zugestellt",
    "Wird voraussichtlich morgen zugestellt",
    "Soll am Montag geliefert werden",
    "Konnte nicht zugestellt werden",
    "Noch nicht abgeholt",
    "Kann in der Filiale abgeholt werden",
    "Beim Absender abgeholt",
    "Vom Händler abgeholt",
    "Sendungsdaten empfangen",
    "Eingeliefert",
    "In Zustellung",
    "Out for delivery",
    "Will be delivered tomorrow",
    "Undelivered",
    "Unterwegs",
  ])("is still on its way: %s", (status) => {
    expect(isDeliveredStatus(status)).toBe(false);
    expect(inferPackageProgress(status)).toBeLessThan(100);
  });

  it("knows cancelled orders", () => {
    expect(["Storniert", "Bestellung annulliert", "Cancelled", "canceled"].every(isCancelledStatus)).toBe(true);
    expect(["Zugestellt", "Teilweise storniert", "Nicht storniert", "Zustellversuch abgebrochen"].some(isCancelledStatus)).toBe(false);
  });
});
