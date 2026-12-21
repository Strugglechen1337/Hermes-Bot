import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { HermesProfile } from "../../shared/types";
import { HandoffCard } from "./HandoffCard";

afterEach(cleanup);

const profiles = [
  { name: "nina-recherche", display_name: "Nina mit einem wirklich sehr langen Anzeigenamen" },
  { name: "mia-einkauf", display_name: "Mia" },
  { name: "geheim", display_name: "Geheim", ui_meta: { "hermes-pocket": { private: true } } },
] as unknown as HermesProfile[];

it("shows status per target, a counter, folded request text and an accessible jump", () => {
  const onOpenBot = vi.fn();
  render(
    <HandoffCard
      fromLabel="Hermes"
      handoff={{ targets: ["nina-recherche", "mia-einkauf", "geheim", "unbekannt"], message: "Finde den Preis", callId: "c1" }}
      status={{ targets: { "nina-recherche": "answered", "mia-einkauf": "open", geheim: "open", unbekannt: "failed" } }}
      profiles={profiles}
      live
      activity={{ "mia-einkauf": { working: true, lastMs: 1 } } as never}
      onOpenBot={onOpenBot}
    />
  );
  expect(screen.getByText("1/4 Antworten")).toBeTruthy();
  const mia = screen.getByRole("button", { name: /Mia: Status offen, gerade aktiv\. Mia öffnen/ });
  fireEvent.click(mia);
  expect(onOpenBot).toHaveBeenCalledWith("mia-einkauf");
  expect(screen.getByRole("button", { name: /Antwort erhalten/ })).toBeTruthy();
  // Private and unknown targets: no name leak, no jump.
  const priv = screen.getByRole("button", { name: "Privater Bot: Status offen" }) as HTMLButtonElement;
  expect(priv.disabled).toBe(true);
  expect(screen.queryByText("Geheim")).toBeNull();
  expect((screen.getByRole("button", { name: "unbekannt: Nicht beantwortet" }) as HTMLButtonElement).disabled).toBe(true);
  // Request text is folded away in a details element.
  expect(screen.getByText("Anfrage anzeigen").closest("details")?.open).toBe(false);
});

it("does not show activity for older rounds and defaults to 'Status offen'", () => {
  render(
    <HandoffCard
      fromLabel="Hermes"
      handoff={{ targets: ["mia-einkauf"], message: "" }}
      profiles={profiles}
      live={false}
      activity={{ "mia-einkauf": { working: true, lastMs: 1 } } as never}
    />
  );
  expect(screen.getByRole("button", { name: "Mia: Status offen" })).toBeTruthy();
  expect(screen.queryByText(/Antworten$/)).toBeNull();
  expect(screen.queryByText("Anfrage anzeigen")).toBeNull();
});

it("shows Hermes' open reason and 'Keine Rückmeldung' for stale open requests", () => {
  render(
    <HandoffCard
      fromLabel="Hermes"
      handoff={{ targets: ["mia-einkauf", "nina-recherche"], message: "" }}
      status={{ targets: { "mia-einkauf": "open", "nina-recherche": "open" }, reasons: { "mia-einkauf": "waiting_approval" } }}
      profiles={profiles}
      live={false}
      stale
      activity={{}}
    />
  );
  expect(screen.getByRole("button", { name: "Mia: Status offen · wartet auf Freigabe" })).toBeTruthy();
  expect(screen.getByRole("button", { name: /: Keine Rückmeldung$/ })).toBeTruthy();
});

it("says 'Keine Rückmeldung' as soon as Hermes reports the wait is over, even in the current round", () => {
  render(
    <HandoffCard
      fromLabel="Hermes"
      handoff={{ targets: ["mia-einkauf"], message: "" }}
      status={{ targets: { "mia-einkauf": "open" }, reasons: { "mia-einkauf": "waiting_approval" }, expired: { "mia-einkauf": true } }}
      profiles={profiles}
      live
      activity={{}}
    />
  );
  expect(screen.getByRole("button", { name: /Mia: Keine Rückmeldung · wartet auf Freigabe/ })).toBeTruthy();
});
