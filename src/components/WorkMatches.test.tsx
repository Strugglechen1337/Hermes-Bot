import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { HermesProfile } from "../../shared/types";
import { WorkMatches } from "./WorkMatches";

vi.mock("../lib/hermesApi", () => ({
  fetchCronJobs: async () => [
    { profile: "hidden", name: "Wetter intern" },
    { profile_name: "nova", name: "Wetter morgens" },
  ],
}));
vi.mock("../lib/taskBoard", () => ({
  restore: () => [
    { bot: "private", title: "Wetter privat" },
    { bot: "nova", title: "Reise", result: "Wetter prüfen" },
  ],
}));
afterEach(cleanup);

it("limits task notes and routines to visible bots and forwards the query", async () => {
  const open = vi.fn();
  render(<WorkMatches profiles={[{name: "nova"} as HermesProfile]} term="Wetter" open={open}/>);
  fireEvent.click(screen.getByText("Reise"));
  expect(open).toHaveBeenCalledWith("tasks", "Wetter");
  fireEvent.click(await screen.findByText("Wetter morgens"));
  expect(open).toHaveBeenCalledWith("routines", "Wetter");
  expect(screen.queryByText(/privat|intern/)).toBeNull();
  expect(screen.getByText("Routinen · 1")).toBeVisible();
  expect(screen.getByText("Aufgaben · 1")).toBeVisible();
});
