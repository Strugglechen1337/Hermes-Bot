import { describe, expect, it } from "vitest";
import { findProblems, packagesFromFile, runOutcome } from "./insights.js";

describe("package overview", () => {
  const now = new Date("2026-11-30T12:00:00Z");
  const file = {
    shipments: [
      { shop: "Amazon", product: "Eiskratzer", status: "Versendet", arrival: "2026-12-01", carrier: "unbekannt", order_number: "302-1", tracking_number: "-" },
      { shop: "MediaMarkt", product: "Spiel", status: "Zugestellt", arrival: "2026-11-28", carrier: "DHL", order_number: "341", tracking_number: "0034" },
      { shop: "Amazon", product: "Alt", status: "Zugestellt", arrival: "2026-11-20" },
      { shop: "Amazon", status: "Versendet" },
    ],
  };

  it("keeps shipments on their way and recently delivered ones, without placeholders", () => {
    const list = packagesFromFile(file, "mika", "Mika", now);
    expect(list.map((p) => p.product)).toEqual(["Eiskratzer", "Spiel"]);
    expect(list[0]).toMatchObject({ carrier: null, trackingNumber: null, orderNumber: "302-1", delivered: false });
    expect(list[1]).toMatchObject({ carrier: "DHL", delivered: true });
    expect(packagesFromFile({ nope: 1 }, "x", "X", now)).toEqual([]);
  });

  it("does not take an announced delivery for a delivered one, and drops cancelled orders", () => {
    const shipments = [
      { product: "Lampe", status: "Wird morgen zugestellt", arrival: "2026-11-20" },
      { product: "Tasse", status: "Storniert" },
      { product: "Kabel", status: "Eingeliefert" },
    ];
    expect(packagesFromFile({ shipments }, "mika", "Mika", now).map((p) => [p.product, p.delivered])).toEqual([
      ["Lampe", false],
      ["Kabel", false],
    ]);
  });
});

describe("routine watcher", () => {
  const run = (id: string, title: string, endReason: string, tokens: number, lastReply = "[SILENT]") => ({
    id,
    title: `${title} · Nov 30 13:0${id.length}`,
    endReason,
    tokens,
    startedAt: 1,
    lastReply,
  });

  it("tells outcomes apart", () => {
    expect(runOutcome("cron_suppressed", "")).toBe("skipped");
    expect(runOutcome("cron_failed", "x")).toBe("failed");
    expect(runOutcome("cron_complete", "[SILENT]")).toBe("silent");
    expect(runOutcome("cron_complete", "Neue Mail")).toBe("reported");
  });

  it("flags failed runs, answers naming a problem and unusually expensive runs only", () => {
    const history = [1, 2, 3, 4, 5].map((n) => run(`h${n}`, "Mails", "cron_complete", 100_000));
    const fresh = [
      run("a", "Mails", "cron_failed", 1000),
      run("bb", "Mails", "cron_complete", 90_000, "Keine neue Mail. Die Push-Benachrichtigung ließ sich nicht versenden, da das Skript nicht vorhanden war."),
      run("ccc", "Mails", "cron_complete", 900_000, "Neue Mail von der Bank"),
      run("dddd", "Mails", "cron_complete", 120_000, "Neue Mail"),
    ];
    const found = findProblems("mika", fresh, [...history, ...fresh]);
    expect(found.map((f) => [f.sessionId, f.kind])).toEqual([
      ["a", "failed"],
      ["bb", "problem"],
      ["ccc", "expensive"],
    ]);
    expect(found[1].detail).toContain("nicht vorhanden");
    const aborted = findProblems("default", [run("e", "Second-Brain-Merge", "cron_complete", 20_000, "**⚠️ Second-Brain-Merge abgebrochen** Die Vorprüfung meldet einen Fetch-Fehler")], []);
    expect(aborted.map((f) => f.kind)).toEqual(["problem"]);
  });
});
