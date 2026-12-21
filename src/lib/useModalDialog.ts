import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The modal that is on top: portals append to <body>, so the last open modal in the document. */
function isTopmost(el: HTMLElement): boolean {
  const modals = document.querySelectorAll('[aria-modal="true"]');
  return modals.length > 0 && modals[modals.length - 1] === el;
}

/**
 * Keyboard behaviour for a modal dialog (v4.58.3):
 * - Escape closes it, but only the topmost dialog (a PDF or picture opened on top closes first),
 * - focus moves into the dialog when it opens (the container itself, so no on-screen keyboard pops up),
 * - Tab and Shift+Tab stay inside the dialog,
 * - focus returns to where it was when the dialog closes.
 */
export function useModalDialog(open: boolean, onClose: () => void, ref: RefObject<HTMLElement | null>): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const el = ref.current;
    if (!el) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!el.contains(document.activeElement)) {
      if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isTopmost(el)) return;
      if (event.key === "Escape" && !event.isComposing) {
        event.preventDefault();
        // Handled here: the app-wide Escape must not close every other overlay as well.
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (n) => n.offsetParent !== null || n === document.activeElement
      );
      if (items.length === 0) {
        event.preventDefault();
        el.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === el || !el.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !el.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    // Capture phase on window: runs before the app-wide shortcut handler.
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      const active = document.activeElement;
      if (previous && previous.isConnected && (!active || active === document.body || el.contains(active))) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [open, ref]);
}
