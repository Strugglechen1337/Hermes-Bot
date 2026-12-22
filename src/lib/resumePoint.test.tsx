import { act, cleanup, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearResumedImage, isResumedImage, type ResumePoint, takeResumePoint, useResumePoint, watchResumePoint } from "./resumePoint";

const Busy = ({ at }: { at: ResumePoint | null }) => {
  useResumePoint(at);
  return null;
};
let visibility: DocumentVisibilityState = "visible";
const turn = (state: DocumentVisibilityState) => act(async () => {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
});

let stop = () => {};
beforeEach(() => {
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  stop = watchResumePoint();
});
afterEach(() => {
  vi.unstubAllGlobals();
  stop();
  cleanup();
  clearResumedImage();
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});

it("goes on where something was being made when the phone was locked, exactly once", async () => {
  render(<><Busy at={{ bot: "nova", session: "s7" }} /><Busy at={{ image: "avatar:nova" }} /></>);
  await turn("hidden");
  expect(takeResumePoint()).toEqual({ bot: "nova", session: "s7", room: undefined, image: "avatar:nova" });
  expect(isResumedImage("avatar:nova")).toBe(true);
  expect(isResumedImage("avatar:mika")).toBe(false);
  clearResumedImage();
  expect(isResumedImage("avatar:nova")).toBe(false);
  expect(takeResumePoint()).toBeNull();
});

it("starts as usual when nothing was going on, when it was finished or when the app simply went on", async () => {
  const { rerender } = render(<Busy at={null} />);
  await turn("hidden");
  expect(takeResumePoint()).toBeNull();
  await turn("visible");
  rerender(<Busy at={{ room: "r1" }} />);
  rerender(<Busy at={null} />);
  await turn("hidden");
  expect(takeResumePoint()).toBeNull();
  await turn("visible");
  rerender(<Busy at={{ room: "r1" }} />);
  await turn("hidden");
  await turn("visible");
  expect(takeResumePoint()).toBeNull();
});

it("notes what is on screen at that very moment, however soon the phone is locked", async () => {
  let work!: (at: ResumePoint | null) => void;
  const View = () => {
    const [at, setAt] = useState<ResumePoint | null>(null);
    work = setAt;
    useResumePoint(at);
    return <p>{at ? "arbeitet" : "ruhig"}</p>;
  };
  const { container } = render(<View />);
  // As in the browser: React runs ordinary effects only some time after the page has changed.
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  const lockedOnceItShows = (at: ResumePoint | null) => new Promise<ResumePoint | null>((done) => {
    const page = new MutationObserver(() => {
      page.disconnect();
      visibility = "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
      done(takeResumePoint());
    });
    page.observe(container, { subtree: true, childList: true, characterData: true });
    setTimeout(() => work(at));
  });
  expect(await lockedOnceItShows({ bot: "nova" })).toMatchObject({ bot: "nova" });
  expect(await lockedOnceItShows(null)).toBeNull();
});

it("starts as usual hours later and with unreadable data", async () => {
  vi.useFakeTimers();
  render(<Busy at={{ room: "r1" }} />);
  await turn("hidden");
  vi.setSystemTime(Date.now() + 59 * 60_000);
  const saved = { ...localStorage } as Record<string, string>;
  expect(takeResumePoint()?.room).toBe("r1");
  for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
  vi.setSystemTime(Date.now() + 2 * 60_000);
  expect(takeResumePoint()).toBeNull();
  for (const key of Object.keys(saved)) localStorage.setItem(key, "{kaputt");
  expect(takeResumePoint()).toBeNull();
});
