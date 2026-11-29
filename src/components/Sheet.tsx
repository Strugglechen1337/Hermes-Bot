import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface SheetProps {
  open: boolean;
  onClose: () => void;
  ariaLabelledBy?: string;
  children: React.ReactNode;
}

const CLOSE_MS = 220;
const DRAG_CLOSE_PX = 110;

/**
 * Renders modal bottom sheets into document.body via a React Portal so they
 * always escape scrolling containers (like .main-scroll on iOS Safari) and sit
 * cleanly above both .topbar and .tabbar with reliable touch scrolling.
 *
 * Slides up on open and down on close (when `open` turns false while mounted) and can be
 * dragged down by its grabber bar.
 */
export const Sheet: React.FC<SheetProps> = ({ open, onClose, ariaLabelledBy, children }) => {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startY: number; dy: number } | null>(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
      return;
    }
    if (!mounted) return;
    setClosing(true);
    const t = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, CLOSE_MS);
    return () => window.clearTimeout(t);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!mounted) return null;

  const onGrabStart = (e: React.TouchEvent) => {
    dragRef.current = { startY: e.touches[0].clientY, dy: 0 };
    if (sheetRef.current) sheetRef.current.style.transition = "none";
  };
  const onGrabMove = (e: React.TouchEvent) => {
    const drag = dragRef.current;
    if (!drag || !sheetRef.current) return;
    drag.dy = Math.max(0, e.touches[0].clientY - drag.startY);
    sheetRef.current.style.transform = `translate3d(0, ${drag.dy}px, 0)`;
  };
  const onGrabEnd = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    const el = sheetRef.current;
    if (!drag || !el) return;
    el.style.transition = "transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)";
    if (drag.dy > DRAG_CLOSE_PX) {
      el.style.transform = "translate3d(0, 100%, 0)";
      window.setTimeout(onClose, 160);
    } else {
      el.style.transform = "";
    }
  };

  return createPortal(
    <div
      className={`sheet-backdrop${closing ? " closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={ariaLabelledBy}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet" ref={sheetRef}>
        <div
          className="sheet-grabber"
          aria-hidden="true"
          onTouchStart={onGrabStart}
          onTouchMove={onGrabMove}
          onTouchEnd={onGrabEnd}
          onTouchCancel={onGrabEnd}
        >
          <span />
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
};
