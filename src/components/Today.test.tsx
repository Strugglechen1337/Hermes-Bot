import { it, expect, vi, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  within,
} from "@testing-library/react";
import type { HermesProfile } from "../../shared/types";
import { Today } from "./Today";
import { TodayOptions } from "./TodayOptions";
vi.mock("../lib/useBotActivity", () => ({ useBotActivity: () => ({}) }));
vi.mock("../lib/hermesApi", () => ({
  fetchCronJobs: async () => [],
  fetchToday: async () => ({
    runs: Array.from({ length: 10 }, (_, i) => ({
      bot: "alpha",
      at: 100 + i,
      routine: "Run " + i,
      outcome: i === 0 ? "failed" : "reported",
    })),
    chatMessages: {},
  }),
}));
const profile = { name: "alpha", display_name: "Alpha" } as HermesProfile;
afterEach(() => {
  cleanup();
  localStorage.clear();
});
it("keeps details off the landing page and puts older failures first in the report", async () => {
  const tasks = vi.fn();
  render(
    <Today
      profiles={[profile]}
      avatars={{}}
      approvals={[
        {
          id: "appr-1",
          bot: "alpha",
          title: "Freigabe Test",
          detail: "",
          createdAt: 100,
          status: "pending",
        },
      ]}
      openBot={vi.fn()}
      review={vi.fn()}
      actions={{ Aufgaben: tasks }}
      unread={0}
    />,
  );
  expect(screen.getByText("Alpha · Freigabe Test")).toBeTruthy();
  expect(await screen.findByText("10 Läufe · 1 Fehler")).toBeTruthy();
  expect(screen.queryByText("Run 0")).toBeNull();
  expect(screen.queryByLabelText("Neue Aufgabe")).toBeNull();
  expect(screen.queryByText("Modelle & Gedächtnis")).toBeNull();
  fireEvent.click(screen.getByText("Aufgaben"));
  expect(tasks).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("Tagesbericht · Bitte prüfen"));
  const sheet = screen.getByRole("dialog");
  expect(within(sheet).getAllByRole("button")[1].textContent).toContain(
    "Run 0",
  );
  expect(within(sheet).getByText("Run 9")).not.toBeVisible();
  fireEvent.click(within(sheet).getByText("Meldungen · 9"));
  expect(within(sheet).getByText("Run 9")).toBeVisible();
});
it("stores a per-device start page", () => {
  render(<TodayOptions providers={[]} profiles={[]} />);
  fireEvent.click(screen.getByText("Startseite & Ansicht"));
  fireEvent.change(screen.getByLabelText(/Beim Öffnen anzeigen/), {
    target: { value: "bots" },
  });
  expect(localStorage.getItem("hp.option.landing")).toBe("bots");
});
