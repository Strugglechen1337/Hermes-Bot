import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Sheet } from "../components/Sheet";
import { watchSideRail } from "./sideRail";

const callbacks = new Set<() => void>();
let width = 0;
let top = 0;
const layout = () => act(() => callbacks.forEach((cb) => cb()));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class {
    constructor(private cb: () => void) {}
    observe() { callbacks.add(this.cb); }
    disconnect() { callbacks.delete(this.cb); }
  });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(() => top);
});
afterEach(() => {
  cleanup();
  callbacks.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("marks a screen that reserves only one side, and follows folding and unfolding", () => {
  const root = document.documentElement;
  width = 84;
  const stop = watchSideRail();
  expect(root.classList.contains("side-rail")).toBe(true);
  width = 0; // unfolded, or a phone that reserves nothing (or both sides alike)
  layout();
  expect(root.classList.contains("side-rail")).toBe(false);
  width = 84;
  layout();
  expect(root.classList.contains("side-rail")).toBe(true);
  const probes = document.body.children.length;
  stop();
  expect(root.classList.contains("side-rail")).toBe(false);
  expect(document.body.children.length).toBe(probes - 1);
  expect(callbacks.size).toBe(0);
});

it("leaves room for the clock only while a sheet reaches up to it", () => {
  top = 300;
  const { unmount } = render(<Sheet open onClose={() => {}}>Inhalt</Sheet>);
  const sheet = document.querySelector(".sheet")!;
  expect(sheet.classList.contains("beside-clock")).toBe(false);
  top = 80; // the content grew
  layout();
  expect(sheet.classList.contains("beside-clock")).toBe(true);
  top = 200;
  layout();
  expect(sheet.classList.contains("beside-clock")).toBe(false);
  unmount();
  expect(callbacks.size).toBe(0);
});
