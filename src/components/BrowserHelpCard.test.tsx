// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import * as hermesApi from "../lib/hermesApi";
import { BrowserHelpCard } from "./BrowserHelpCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const tap = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

it("opens the bot's browser, and says so when it is not reachable", async () => {
  const desktop = { available: true, id: "9224", path: "/desk/9224/", online: true };
  const ask = vi.spyOn(hermesApi, "fetchBrowserDesktop").mockResolvedValueOnce({ ...desktop, online: false }).mockRejectedValueOnce(new Error("offline")).mockResolvedValue(desktop);
  const [onOpen, onDone] = [vi.fn(), vi.fn()];
  render(<BrowserHelpCard profileName="lena" botLabel="Lena" hint="Bitte den Robotertest lösen" onOpen={onOpen} onDone={onDone} onClose={() => {}} />);
  expect(screen.getByText("Lena braucht dich im Browser")).toBeTruthy();
  for (let i = 0; i < 2; i += 1) {
    await tap("Browser übernehmen");
    expect(screen.getByRole("alert").textContent).toContain("nicht erreichbar");
  }
  await tap("Browser übernehmen");
  expect(ask).toHaveBeenCalledWith("lena");
  expect(onOpen).toHaveBeenCalledWith(desktop);
  await tap("Ist schon erledigt");
  expect(onDone).toHaveBeenCalledTimes(1);
});
