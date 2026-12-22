import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { imageProgress } from "../lib/imageGen";
import { ImageGenSheet } from "./ImageGenSheet";

const api = vi.hoisted(() => ({ startImageJob: vi.fn(), fetchImageJob: vi.fn() }));
vi.mock("../lib/imageGen", async (original) => ({ ...(await original<object>()), ...api }));

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const pictures = () => [...document.querySelectorAll(".imggen-tile")].map((el) => el.querySelector("img")?.getAttribute("src")?.slice(-3) ?? "wartet");
const percent = () => Number(screen.getByRole("progressbar").getAttribute("aria-valuenow"));

beforeEach(() => {
  vi.useFakeTimers();
  api.startImageJob.mockResolvedValue("job");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("ImageGenSheet", () => {
  it("shows a moving bar and every picture in its place as soon as it is done", async () => {
    api.fetchImageJob.mockResolvedValue({ status: "running", images: [] });
    render(<ImageGenSheet open kind="avatar" title="Profilbild erzeugen" onPick={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole("progressbar")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Bilder erzeugen" }));
    await pass(3000);
    expect(pictures()).toEqual(["wartet", "wartet", "wartet"]);
    expect(screen.getByText("Jedes Bild erscheint, sobald es fertig ist.")).toBeTruthy();
    const early = percent();
    await pass(12_000);
    const later = percent();
    expect(later).toBeGreaterThan(early);
    api.fetchImageJob.mockResolvedValue({ status: "running", images: ["job-1"] });
    await pass(3000);
    expect(pictures()).toEqual(["wartet", "b-1", "wartet"]);
    expect(screen.getByText("1 von 3 fertig")).toBeTruthy();
    expect(percent()).toBeGreaterThan(later);
    // One picture was refused: only the others are left in the end.
    api.fetchImageJob.mockResolvedValue({ status: "done", images: ["job-0", "job-1"] });
    await pass(3000);
    expect(pictures()).toEqual(["b-0", "b-1"]);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("button", { name: "Neue Vorschläge" })).toBeTruthy();
  });

  it("lets a picture be taken while the others are still being made", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bild")));
    api.fetchImageJob.mockResolvedValue({ status: "running", images: ["job-2"] });
    const onPick = vi.fn();
    const onClose = vi.fn();
    render(<ImageGenSheet open kind="avatar" title="Profilbild erzeugen" onPick={onPick} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Bilder erzeugen" }));
    await pass(3000);
    fireEvent.click(screen.getByRole("button", { name: "Dieses Bild übernehmen" }));
    await pass(50);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

it("moves the bar on, never back and never to the end by time alone", () => {
  const steps = [0, 5, 20, 40, 90, 600].map((s) => imageProgress(s * 1000, 0, 3));
  expect(steps[0]).toBe(0);
  for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1]);
  expect(steps.at(-1)).toBeLessThan(0.93);
  expect(imageProgress(36_000, 1, 3)).toBeGreaterThan(imageProgress(36_000, 0, 3));
  expect(imageProgress(36_000, 3, 3)).toBeCloseTo(0.97);
});
