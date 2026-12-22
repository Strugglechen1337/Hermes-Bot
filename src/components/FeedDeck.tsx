import React, { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ChevronDown, ChevronUp, Clock, Heart, X } from "lucide-react";
import type { FeedItemDto } from "../lib/hermesApi";
import { feedCategoryIcon, feedCategoryLabel, isFeedNotice } from "../lib/feedCategories";
import { formatRelativeTime } from "../lib/format";

export type SwipeVerdict = "like" | "less" | "keep";

const EXIT_MS = 240;
/** Far enough, or fast enough, to count as a decision. */
const SWIPE_PX = 96;
const FLICK_PX = 36;
const FLICK_SPEED = 0.55;

interface FeedDeckProps {
  /** The front card first. */
  items: FeedItemDto[];
  botLabel: (item: FeedItemDto) => string;
  onVerdict: (item: FeedItemDto, verdict: SwipeVerdict) => void;
  /** Links and buttons shown once a card is opened. */
  renderActions: (item: FeedItemDto) => React.ReactNode;
}

const lessLabel = (item: FeedItemDto) => (isFeedNotice(item.category) ? "Erledigt" : "Nicht mehr");

const prefersStill = () =>
  typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/** Moves a card without a React render per finger movement. */
function place(el: HTMLElement, dx: number, animate: boolean) {
  el.style.transition = animate ? `transform ${EXIT_MS}ms ease-out, opacity ${EXIT_MS}ms ease-out` : "none";
  el.style.transform = dx ? `translateX(${dx}px) rotate(${dx / 22}deg)` : "";
  el.style.setProperty("--like", String(Math.min(1, Math.max(0, dx / SWIPE_PX))));
  el.style.setProperty("--less", String(Math.min(1, Math.max(0, -dx / SWIPE_PX))));
}

function clearPlace(el: HTMLElement) {
  for (const name of ["transition", "transform", "opacity", "--like", "--less"]) el.style.removeProperty(name);
}

const SwipeCard = React.forwardRef<
  HTMLElement,
  { item: FeedItemDto; front: boolean; botLabel: string; open: boolean; onToggle: () => void; actions: React.ReactNode }
>(({ item, front, botLabel, open, onToggle, actions }, ref) => {
  const [broken, setBroken] = useState(false);
  const label = feedCategoryLabel(item.category);
  return (
    <article
      ref={ref}
      className={`swipe-card${front ? " front" : ""}${open ? " open" : ""}`}
      aria-label={item.title}
      aria-hidden={front ? undefined : true}
      inert={!front}
    >
      <div className={`swipe-pic feed-cat-icon cat-${item.category}`}>
        {item.imageUrl && !broken ? (
          <img src={item.imageUrl} alt="" draggable={false} onError={() => setBroken(true)} />
        ) : (
          feedCategoryIcon(item.category, 76)
        )}
        {item.highlight?.badge && <span className="swipe-badge">{item.highlight.badge}</span>}
      </div>
      <span className="swipe-stamp like" aria-hidden="true">Gut</span>
      <span className="swipe-stamp less" aria-hidden="true">{lessLabel(item)}</span>
      <div className="swipe-text">
        <div className="feed-card-meta">
          <span className="feed-cat-name">{label}</span>
          <span>·</span>
          <span>{botLabel}</span>
          <span>·</span>
          <span>{formatRelativeTime(item.createdAt)}</span>
        </div>
        <div className="swipe-title-row">
          <h2>{item.title}</h2>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label={open ? "Weniger zeigen" : "Ganze Karte zeigen"}
            aria-expanded={open}
            onClick={onToggle}
          >
            {open ? <ChevronDown size={20} /> : <ChevronUp size={20} />}
          </button>
        </div>
        <p className="swipe-body">{item.body}</p>
        {open && item.highlight && (
          <div className={`feed-highlight-box tone-${item.highlight.tone || "info"}`}>
            <div className="feed-highlight-title">{item.highlight.title}</div>
            {item.highlight.subtitle && <div className="feed-highlight-sub">{item.highlight.subtitle}</div>}
          </div>
        )}
        {open && actions}
      </div>
    </article>
  );
});
SwipeCard.displayName = "SwipeCard";

/** One big card at a time: right is good, left is never again, and leaving it in is fine too. */
export const FeedDeck: React.FC<FeedDeckProps> = ({ items, botLabel, onVerdict, renderActions }) => {
  const frontEl = useRef<HTMLElement | null>(null);
  const busy = useRef(false);
  const exitTimer = useRef<number | null>(null);
  /** The decision whose card is still flying out. */
  const pending = useRef<(() => void) | null>(null);
  const drag = useRef<{ pointer: number; x: number; y: number; dx: number; at: number; moving: boolean } | null>(null);
  /** A mouse click follows every drag: that one must not open the card. */
  const justDragged = useRef(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => () => {
    if (exitTimer.current !== null) window.clearTimeout(exitTimer.current);
    // Leaving the feed right after a swipe must not lose it.
    pending.current?.();
    pending.current = null;
  }, []);

  const front = items[0];
  const decide = useCallback(
    (verdict: SwipeVerdict) => {
      const el = frontEl.current;
      if (!front || !el || busy.current) return;
      const finish = () => {
        exitTimer.current = null;
        pending.current = null;
        busy.current = false;
        // The new front card has to be there before this one is put back in place, or it would flash up again.
        flushSync(() => {
          setOpenId(null);
          onVerdict(front, verdict);
        });
        clearPlace(el);
      };
      if (prefersStill()) return finish();
      busy.current = true;
      pending.current = () => onVerdict(front, verdict);
      if (verdict === "keep") {
        place(el, 0, true);
        el.style.transform = "translateY(-48px) scale(0.92)";
        el.style.opacity = "0";
      } else {
        const away = Math.max(window.innerWidth, 480);
        place(el, verdict === "like" ? away : -away, true);
      }
      exitTimer.current = window.setTimeout(finish, EXIT_MS);
    },
    [front, onVerdict]
  );

  const onPointerDown = (e: React.PointerEvent) => {
    justDragged.current = false;
    // A second finger is ignored; the same pointer pressing again means its release was never seen.
    if (busy.current || (drag.current && drag.current.pointer !== e.pointerId)) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (!frontEl.current?.contains(target) || target.closest("button, a")) return;
    drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, at: e.timeStamp, moving: false };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = frontEl.current;
    if (!d || !el || d.pointer !== e.pointerId) return;
    if (e.pointerType === "mouse" && e.buttons === 0) {
      // The mouse was released outside the card.
      endDrag(e, true);
      return;
    }
    d.dx = e.clientX - d.x;
    if (!d.moving) {
      if (Math.abs(d.dx) < 8 || Math.abs(d.dx) < Math.abs(e.clientY - d.y)) return;
      d.moving = true;
      d.at = e.timeStamp;
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    }
    place(el, d.dx, false);
  };

  const endDrag = (e: React.PointerEvent, cancelled: boolean) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    if (!d.moving) return;
    justDragged.current = true;
    const speed = Math.abs(d.dx) / Math.max(1, e.timeStamp - d.at);
    const decided = Math.abs(d.dx) >= SWIPE_PX || (Math.abs(d.dx) >= FLICK_PX && speed >= FLICK_SPEED);
    if (decided && !cancelled) decide(d.dx > 0 ? "like" : "less");
    else if (frontEl.current) place(frontEl.current, 0, true);
  };

  const toggle = (id: string) => setOpenId((cur) => (cur === id ? null : id));

  if (!front) return null;
  return (
    <div className="swipe-deck">
      <div
        className="swipe-stack"
        role="group"
        aria-label="Feed-Karten"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "ArrowRight") decide("like");
          else if (e.key === "ArrowLeft") decide("less");
          else return;
          e.preventDefault();
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endDrag(e, false)}
        onPointerCancel={(e) => endDrag(e, true)}
        onClick={(e) => {
          if (justDragged.current) {
            justDragged.current = false;
            return;
          }
          const target = e.target as HTMLElement;
          if (!busy.current && frontEl.current?.contains(target) && !target.closest("button, a")) toggle(front.id);
        }}
      >
        {items
          .slice(0, 2)
          .reverse()
          .map((item) => (
            <SwipeCard
              key={item.id}
              ref={item === front ? frontEl : undefined}
              item={item}
              front={item === front}
              botLabel={botLabel(item)}
              open={openId === item.id}
              onToggle={() => toggle(item.id)}
              actions={item === front && openId === item.id ? renderActions(item) : null}
            />
          ))}
      </div>
      <div className="swipe-buttons">
        <button type="button" className="swipe-btn less" onClick={() => decide("less")}>
          <span><X size={26} /></span>{lessLabel(front)}
        </button>
        <button type="button" className="swipe-btn keep" onClick={() => decide("keep")}>
          <span><Clock size={22} /></span>Drin lassen
        </button>
        <button type="button" className="swipe-btn like" onClick={() => decide("like")}>
          <span><Heart size={25} /></span>Finde ich gut
        </button>
      </div>
    </div>
  );
};
