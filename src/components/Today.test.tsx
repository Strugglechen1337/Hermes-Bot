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
import { ViewOptions } from "./TodayOptions";
const browserCall = vi.hoisted(() => vi.fn(async (_names: string[]) => ["alpha", "beta"]));
const cronJobs = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("../lib/useBotActivity", () => ({ useBotActivity: () => ({}) }));
vi.mock("../lib/hermesApi", () => ({
  fetchBotsWithBrowser: (names: string[]) => browserCall(names),
  fetchCronJobs: async () => cronJobs.list,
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
  cronJobs.list = [];
});
const job = (id: string, schedule_display: string, minutes: number) => ({
  id,
  name: id,
  profile: "alpha",
  enabled: true,
  schedule_display,
  next_run_at: new Date(Date.now() + minutes * 60_000).toISOString(),
});
const landing = () =>
  render(<Today profiles={[profile]} avatars={{}} approvals={[]} openBot={vi.fn()} review={vi.fn()} actions={{}} unread={0} />);
it("shows the next real routine, not the check that runs every few minutes", async () => {
  cronJobs.list = [job("Wächter", "every 2m", 1), job("Regen", "*/5 6-22 * * *", 3), job("Morgenbericht", "15 5 * * *", 90)];
  landing();
  expect(await screen.findByText("Morgenbericht")).toBeTruthy();
  expect(screen.queryByText("Wächter")).toBeNull();
  expect(screen.queryByText("Regen")).toBeNull();
});
it("still shows a constant check when nothing else is planned", async () => {
  cronJobs.list = [job("Wächter", "every 2m", 1)];
  landing();
  expect(await screen.findByText("Wächter")).toBeTruthy();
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
  const background = vi.fn();
  render(<ViewOptions background="Standard" onBackground={background} />);
  fireEvent.click(screen.getByText("Ansicht"));
  fireEvent.click(screen.getByText("Chat-Hintergrund"));
  expect(background).toHaveBeenCalledOnce();
  fireEvent.change(screen.getByLabelText(/Beim Öffnen anzeigen/), {
    target: { value: "bots" },
  });
  expect(localStorage.getItem("hp.option.landing")).toBe("bots");
});

function renderSearch() {
  const spies = { openBrowser: vi.fn(), openBot: vi.fn(), usage: vi.fn(), searchAll: vi.fn() };
  render(
    <Today
      profiles={["alpha", "beta", "gamma"].map((n) => ({ name: n, display_name: n[0].toUpperCase() + n.slice(1) }) as HermesProfile)}
      avatars={{}}
      approvals={[]}
      openBot={spies.openBot}
      openBrowser={spies.openBrowser}
      searchAll={spies.searchAll}
      review={vi.fn()}
      actions={{ Verbrauch: spies.usage }}
      unread={0}
    />,
  );
  const input = screen.getByLabelText("Befehlspalette");
  return { ...spies, input, type: (value: string) => fireEvent.change(input, { target: { value } }) };
}
it("offers the live browser of every bot that has one, and asks the server only then", async () => {
  browserCall.mockClear();
  const s = renderSearch();
  s.type("alpha");
  expect(browserCall).not.toHaveBeenCalled();
  s.type("browser");
  const alpha = await screen.findByRole("button", { name: "Browser · Alpha" });
  expect(browserCall).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: "Browser · Gamma" })).toBeNull();
  // fireEvent returns false when the default action (a click on the newly focused row) is prevented
  expect(fireEvent.keyDown(s.input, { key: "Enter" })).toBe(false);
  expect(document.activeElement).toBe(alpha);
  s.type("beta browser");
  expect(screen.queryByRole("button", { name: "Browser · Alpha" })).toBeNull();
  fireEvent.keyDown(s.input, { key: "Enter" });
  expect(s.openBrowser).toHaveBeenCalledWith("beta");
  expect(s.searchAll).not.toHaveBeenCalled();
});
it("finds an action by another word for it", () => {
  const s = renderSearch();
  s.type("kosten");
  fireEvent.click(screen.getByRole("button", { name: "Verbrauch" }));
  expect(s.usage).toHaveBeenCalledOnce();
});
