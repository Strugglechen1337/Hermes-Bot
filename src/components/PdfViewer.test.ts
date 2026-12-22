import { describe, expect, it, vi } from "vitest";

vi.mock("pdfjs-dist", () => ({ GlobalWorkerOptions: {}, getDocument: vi.fn() }));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "/worker.mjs" }));

const { clampZoom, createDoubleTap, scrollAfterZoom } = await import("./PdfViewer");

describe("pdf viewer zoom", () => {
  it("keeps the zoom between 1× and 4×", () => {
    expect(clampZoom(0.5)).toBe(1);
    expect(clampZoom(2.2)).toBe(2.2);
    expect(clampZoom(9)).toBe(4);
    expect(clampZoom(Number.NaN)).toBe(1);
  });

  it("keeps the point under the fingers in place", () => {
    // fingers at (100, 200) of the viewport, scrolled to (0, 300), zooming 2×
    expect(scrollAfterZoom({ left: 0, top: 300 }, { x: 100, y: 200 }, 2)).toEqual({ left: 100, top: 800 });
    // zooming back out never scrolls below 0
    expect(scrollAfterZoom({ left: 10, top: 0 }, { x: 100, y: 200 }, 0.5)).toEqual({ left: 0, top: 0 });
  });

  it("takes two still taps for a double tap, but not quick swipes", () => {
    const taps = createDoubleTap();
    expect(taps.start(100, 100, 0)).toBe(false);
    taps.end(80);
    expect(taps.start(104, 98, 200)).toBe(true);
    expect(taps.start(100, 500, 1000)).toBe(false);
    taps.move(100, 380);
    taps.end(1080);
    expect(taps.start(100, 500, 1200)).toBe(false);
  });
});
