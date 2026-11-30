import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus, Share2, X } from "lucide-react";
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;

const MAX_PAGES = 200;
const ZOOMS = [1, 1.5, 2, 3];

/**
 * Reads a PDF inside the app (all pages, scrollable, zoom in steps). iOS shows only the first page of an
 * embedded PDF, so the pages are drawn with pdf.js. This file is loaded only when a PDF is opened.
 */
const PdfViewer: React.FC<{ src: string; filename: string; onClose: () => void; onShare?: () => void }> = ({
  src,
  filename,
  onClose,
  onShare,
}) => {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoomIdx, setZoomIdx] = useState(0);
  const [visiblePage, setVisiblePage] = useState(1);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    let task: ReturnType<typeof getDocument> | null = null;
    (async () => {
      try {
        const res = await fetch(src, { credentials: "same-origin" });
        if (!res.ok) throw new Error(res.status === 403 || res.status === 404 ? "Datei nicht gefunden oder nicht freigegeben" : `HTTP ${res.status}`);
        const data = new Uint8Array(await res.arrayBuffer());
        if (cancelled) return;
        task = getDocument({ data });
        const loaded = await task.promise;
        if (!cancelled) setDoc(loaded);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error && err.message ? err.message : "PDF konnte nicht geöffnet werden");
      }
    })();
    return () => {
      cancelled = true;
      if (task) void task.destroy();
    };
  }, [src]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const pageCount = doc ? Math.min(doc.numPages, MAX_PAGES) : 0;
  const zoom = ZOOMS[zoomIdx];

  return createPortal(
    <div className="pdf-viewer" role="dialog" aria-modal="true" aria-label={filename}>
      <div className="pdf-viewer-bar">
        <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
          <X size={20} />
        </button>
        <div className="pdf-viewer-title">
          <span className="pdf-viewer-name">{filename}</span>
          {pageCount > 0 && (
            <span className="pdf-viewer-sub">
              Seite {visiblePage} von {doc!.numPages}
            </span>
          )}
        </div>
        <button
          type="button"
          className="icon-btn ghost"
          aria-label="Verkleinern"
          disabled={zoomIdx === 0}
          onClick={() => setZoomIdx((z) => Math.max(0, z - 1))}
        >
          <Minus size={18} />
        </button>
        <button
          type="button"
          className="icon-btn ghost"
          aria-label="Vergrößern"
          disabled={zoomIdx === ZOOMS.length - 1}
          onClick={() => setZoomIdx((z) => Math.min(ZOOMS.length - 1, z + 1))}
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
        {error ? (
          <p className="pdf-viewer-msg">{error}</p>
        ) : !doc ? (
          <p className="pdf-viewer-msg">PDF wird geladen…</p>
        ) : (
          <>
            {Array.from({ length: pageCount }, (_, i) => (
              <PdfPage key={i} doc={doc} pageNumber={i + 1} zoom={zoom} root={scrollRef} onVisible={setVisiblePage} />
            ))}
            {doc.numPages > MAX_PAGES && (
              <p className="pdf-viewer-msg">Nur die ersten {MAX_PAGES} Seiten werden angezeigt. Zum Weiterlesen teilen oder sichern.</p>
            )}
          </>
        )}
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
  onVisible: (page: number) => void;
}> = ({ doc, pageNumber, zoom, root, onVisible }) => {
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
          if (e.isIntersecting) setNear(true);
          if (e.intersectionRatio > 0.4) onVisible(pageNumber);
        }
      },
      { root: root.current, rootMargin: "600px 0px", threshold: [0, 0.4] }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [pageNumber, root, onVisible]);

  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    (async () => {
      const page = await doc.getPage(pageNumber);
      if (cancelled) return;
      const base = page.getViewport({ scale: 1 });
      setRatio(base.height / base.width);
      const cssWidth = (root.current?.clientWidth || window.innerWidth) * zoom - 16;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: (cssWidth / base.width) * dpr });
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const t = page.render({ canvas, viewport });
      task = t;
      await t.promise.catch(() => undefined);
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, pageNumber, zoom, near, root]);

  return (
    <div ref={wrapRef} className="pdf-viewer-page" style={{ width: `calc(${zoom * 100}% - 16px)`, aspectRatio: `1 / ${ratio}` }}>
      <canvas ref={canvasRef} aria-label={`Seite ${pageNumber}`} />
    </div>
  );
};

export default PdfViewer;
