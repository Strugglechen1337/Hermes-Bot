import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useModalDialog } from "../lib/useModalDialog";
import { Minus, Plus, Share2, X } from "lucide-react";
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;

const MAX_PAGES = 200;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
/** Canvas pixels per page; iOS runs out of canvas memory with many large pages. */
const MAX_CANVAS_PIXELS = 5_000_000;

export function clampZoom(z: number): number {
  if (!Number.isFinite(z)) return MIN_ZOOM;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

/**
 * Where to scroll after a zoom so the point under the fingers stays put. `focus` is the point in the
 * viewport (relative to the scroll box), `scroll` the scroll offset before, `factor` new zoom / old zoom.
 */
export function scrollAfterZoom(scroll: { left: number; top: number }, focus: { x: number; y: number }, factor: number) {
  return {
    left: Math.max(0, (scroll.left + focus.x) * factor - focus.x),
    top: Math.max(0, (scroll.top + focus.y) * factor - focus.y),
  };
}

/**
 * Double tap: two short touches that stay where they are, close together. Quick swipes while reading are none.
 * `start` tells whether this touch completes a double tap.
 */
export function createDoubleTap() {
  let down: { x: number; y: number; at: number } | null = null;
  let last: { x: number; y: number; at: number } | null = null;
  const near = (a: { x: number; y: number }, x: number, y: number, max: number) => Math.hypot(a.x - x, a.y - y) <= max;
  return {
    start(x: number, y: number, now: number): boolean {
      const second = last !== null && now - last.at < 300 && near(last, x, y, 40);
      last = null;
      down = second ? null : { x, y, at: now };
      return second;
    },
    move(x: number, y: number) {
      if (down && !near(down, x, y, 10)) down = null;
    },
    end(now: number) {
      last = down && now - down.at < 300 ? { ...down, at: now } : null;
      down = null;
    },
    cancel() {
      down = null;
      last = null;
    },
  };
}

type Pinch = { startDist: number; startZoom: number; focus: { x: number; y: number }; scroll: { left: number; top: number }; live: number };

/**
 * Reads a PDF inside the app: all pages, zoom with two fingers, a double tap or the buttons. iOS shows only
 * the first page of an embedded PDF, so the pages are drawn with pdf.js. Loaded only when a PDF is opened.
 */
const PdfViewer: React.FC<{ src: string; filename: string; onClose: () => void; onShare?: () => void }> = ({
  src,
  filename,
  onClose,
  onShare,
}) => {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [visiblePage, setVisiblePage] = useState(1);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef(1);
  const pendingScrollRef = useRef<{ left: number; top: number } | null>(null);
  const viewerRef = useRef<HTMLDivElement | null>(null);
  // Escape closes only this viewer, not the sheets below it
  useModalDialog(true, onClose, viewerRef);

  useEffect(() => {
    let cancelled = false;
    const abort = new AbortController();
    setDoc(null);
    setError(null);
    zoomRef.current = 1;
    setZoom(1);
    setVisiblePage(1);
    let task: ReturnType<typeof getDocument> | null = null;
    let loadedDoc: PDFDocumentProxy | null = null;
    (async () => {
      try {
        const res = await fetch(src, { credentials: "same-origin", signal: abort.signal });
        if (!res.ok) throw new Error(res.status === 403 || res.status === 404 ? "Datei nicht gefunden oder nicht freigegeben" : `HTTP ${res.status}`);
        const data = new Uint8Array(await res.arrayBuffer());
        if (cancelled) return;
        task = getDocument({ data });
        const loaded = await task.promise;
        if (cancelled) {
          void loaded.cleanup();
          return;
        }
        loadedDoc = loaded;
        setDoc(loaded);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error && err.message ? err.message : "PDF konnte nicht geöffnet werden");
      }
    })();
    return () => {
      cancelled = true;
      abort.abort();
      if (loadedDoc) void loadedDoc.cleanup();
      if (task) void task.destroy();
    };
  }, [src]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  /** Sets a new zoom keeping `focus` (viewport point in the scroll box) in place. */
  const zoomTo = (next: number, focus?: { x: number; y: number }, from?: { zoom: number; scroll: { left: number; top: number } }) => {
    const box = scrollRef.current;
    const target = clampZoom(next);
    const base = from?.zoom ?? zoomRef.current;
    if (!box || Math.abs(target - base) < 0.01) {
      if (from && box) pendingScrollRef.current = from.scroll;
      return;
    }
    const f = focus ?? { x: box.clientWidth / 2, y: box.clientHeight / 2 };
    pendingScrollRef.current = scrollAfterZoom(from?.scroll ?? { left: box.scrollLeft, top: box.scrollTop }, f, target / base);
    zoomRef.current = target;
    setZoom(target);
  };

  // Page counter: the page under the middle of the screen.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || !doc) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const mid = box.getBoundingClientRect().top + box.clientHeight / 2;
      const pages = box.querySelectorAll<HTMLElement>(".pdf-viewer-page");
      for (let i = 0; i < pages.length; i++) {
        const r = pages[i].getBoundingClientRect();
        if (r.bottom >= mid) {
          setVisiblePage(i + 1);
          return;
        }
      }
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    box.addEventListener("scroll", onScroll, { passive: true });
    update();
    return () => {
      box.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [doc, zoom]);

  useLayoutEffect(() => {
    const box = scrollRef.current;
    const pos = pendingScrollRef.current;
    if (!box || !pos) return;
    pendingScrollRef.current = null;
    box.scrollLeft = pos.left;
    box.scrollTop = pos.top;
  }, [zoom]);

  // Two-finger pinch: scales the pages live with a CSS transform, then redraws them sharp at the new zoom.
  useEffect(() => {
    const box = scrollRef.current;
    const content = contentRef.current;
    if (!box || !content) return;
    let pinch: Pinch | null = null;
    const taps = createDoubleTap();
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const mid = (t: TouchList) => {
      const r = box.getBoundingClientRect();
      return { x: (t[0].clientX + t[1].clientX) / 2 - r.left, y: (t[0].clientY + t[1].clientY) / 2 - r.top };
    };
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        taps.cancel();
        e.preventDefault();
        const focus = mid(e.touches);
        pinch = {
          startDist: dist(e.touches) || 1,
          startZoom: zoomRef.current,
          focus,
          scroll: { left: box.scrollLeft, top: box.scrollTop },
          live: 1,
        };
        content.style.transformOrigin = `${box.scrollLeft + focus.x}px ${box.scrollTop + focus.y}px`;
        content.style.willChange = "transform";
        return;
      }
      if (e.touches.length === 1) {
        const { clientX, clientY } = e.touches[0];
        if (taps.start(clientX, clientY, Date.now())) {
          e.preventDefault();
          const r = box.getBoundingClientRect();
          zoomTo(zoomRef.current > 1.05 ? 1 : 2.5, { x: clientX - r.left, y: clientY - r.top });
        }
      }
    };
    const onMove = (e: TouchEvent) => {
      if (!pinch && e.touches.length === 1) taps.move(e.touches[0].clientX, e.touches[0].clientY);
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const wanted = clampZoom(pinch.startZoom * (dist(e.touches) / pinch.startDist));
      pinch.live = wanted / pinch.startZoom;
      content.style.transform = `scale(${pinch.live})`;
    };
    const onEnd = (e: TouchEvent) => {
      if (!pinch && e.touches.length === 0) {
        if (e.type === "touchend") taps.end(Date.now());
        else taps.cancel();
      }
      if (!pinch || e.touches.length >= 2) return;
      const p = pinch;
      pinch = null;
      content.style.transform = "";
      content.style.transformOrigin = "";
      content.style.willChange = "";
      zoomTo(p.startZoom * p.live, p.focus, { zoom: p.startZoom, scroll: p.scroll });
    };
    box.addEventListener("touchstart", onStart, { passive: false });
    box.addEventListener("touchmove", onMove, { passive: false });
    box.addEventListener("touchend", onEnd);
    box.addEventListener("touchcancel", onEnd);
    return () => {
      box.removeEventListener("touchstart", onStart);
      box.removeEventListener("touchmove", onMove);
      box.removeEventListener("touchend", onEnd);
      box.removeEventListener("touchcancel", onEnd);
    };
  }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps

  const pageCount = doc ? Math.min(doc.numPages, MAX_PAGES) : 0;

  return createPortal(
    <div ref={viewerRef} className="pdf-viewer" role="dialog" aria-modal="true" aria-label={filename}>
      <div className="pdf-viewer-bar">
        <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
          <X size={20} />
        </button>
        <div className="pdf-viewer-title">
          <span className="pdf-viewer-name">{filename}</span>
          {pageCount > 0 && (
            <span className="pdf-viewer-sub">
              Seite {visiblePage} von {doc!.numPages}
              {zoom > 1.05 ? ` · ${Math.round(zoom * 100)} %` : ""}
            </span>
          )}
        </div>
        <button
          type="button"
          className="icon-btn ghost"
          aria-label="Verkleinern"
          disabled={zoom <= MIN_ZOOM + 0.01}
          onClick={() => zoomTo(zoom / 1.5)}
        >
          <Minus size={18} />
        </button>
        <button
          type="button"
          className="icon-btn ghost"
          aria-label="Vergrößern"
          disabled={zoom >= MAX_ZOOM - 0.01}
          onClick={() => zoomTo(zoom * 1.5)}
        >
          <Plus size={18} />
        </button>
        {onShare && (
          <button type="button" className="icon-btn ghost" aria-label="Teilen oder sichern" onClick={onShare}>
            <Share2 size={18} />
          </button>
        )}
      </div>
      <div className="pdf-viewer-scroll" ref={scrollRef}>
        <div className="pdf-viewer-content" ref={contentRef} style={{ width: `${zoom * 100}%` }}>
          {error ? (
            <p className="pdf-viewer-msg">{error}</p>
          ) : !doc ? (
            <p className="pdf-viewer-msg">PDF wird geladen…</p>
          ) : (
            <>
              {Array.from({ length: pageCount }, (_, i) => (
                <PdfPage key={i} doc={doc} pageNumber={i + 1} zoom={zoom} root={scrollRef} />
              ))}
              {doc.numPages > MAX_PAGES && (
                <p className="pdf-viewer-msg">Nur die ersten {MAX_PAGES} Seiten werden angezeigt. Zum Weiterlesen teilen oder sichern.</p>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

/** One page: drawn when it comes near the screen, at the sharpness of the current width and zoom. */
const PdfPage: React.FC<{
  doc: PDFDocumentProxy;
  pageNumber: number;
  zoom: number;
  root: React.RefObject<HTMLDivElement | null>;
}> = ({ doc, pageNumber, zoom, root }) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [near, setNear] = useState(pageNumber <= 2);
  const [ratio, setRatio] = useState(1.414);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          setNear(e.isIntersecting);
        }
      },
      { root: root.current, rootMargin: "900px 0px" }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      // Synchronously release backing GPU/RAM pixels when PdfViewer closes
      const canvas = canvasRef.current;
      if (canvas && (canvas.width > 0 || canvas.height > 0)) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, [pageNumber, root]);

  useEffect(() => {
    if (!near) {
      // Release GPU/RAM backing store for far-offscreen pages so 20+ page PDFs never Jetsam-crash iOS Safari
      const canvas = canvasRef.current;
      if (canvas && (canvas.width > 0 || canvas.height > 0)) {
        canvas.width = 0;
        canvas.height = 0;
      }
      return;
    }
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    // A short pause so a pinch that ends in several steps redraws once.
    const timer = window.setTimeout(async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        setRatio(base.height / base.width);
        const cssWidth = wrapRef.current?.clientWidth || (root.current?.clientWidth || window.innerWidth) * zoom - 16;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        let scale = (cssWidth / base.width) * dpr;
        const pixels = base.width * base.height * scale * scale;
        if (pixels > MAX_CANVAS_PIXELS) scale *= Math.sqrt(MAX_CANVAS_PIXELS / pixels);
        const viewport = page.getViewport({ scale });
        if (!canvasRef.current || cancelled) return;
        // Drawn off screen and copied in one step, so the old picture stays until the sharp one is ready.
        const off = document.createElement("canvas");
        off.width = Math.floor(viewport.width);
        off.height = Math.floor(viewport.height);
        const t = page.render({ canvas: off, viewport });
        task = t;
        const ok = await t.promise.then(() => true).catch(() => false);
        const canvas = canvasRef.current;
        if (!ok || cancelled || !canvas) {
          off.width = 0;
          off.height = 0;
          return;
        }
        canvas.width = off.width;
        canvas.height = off.height;
        canvas.getContext("2d")?.drawImage(off, 0, 0);
        off.width = 0;
        off.height = 0;
      } catch {
        // Document closed or page cancelled mid-render
      }
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      task?.cancel();
    };
  }, [doc, pageNumber, zoom, near, root]);

  return (
    <div ref={wrapRef} className="pdf-viewer-page" style={{ aspectRatio: `1 / ${ratio}` }}>
      <canvas ref={canvasRef} aria-label={`Seite ${pageNumber}`} />
    </div>
  );
};

export default PdfViewer;
