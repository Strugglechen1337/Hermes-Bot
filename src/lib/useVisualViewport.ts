import { useEffect, useState } from "react";

interface VisualViewportState {
  keyboardOpen: boolean;
}

function isTextInputFocused(): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) {
    return !["file", "checkbox", "radio", "button", "submit"].includes(el.type);
  }
  if (el instanceof HTMLElement && el.isContentEditable) return true;
  return false;
}

/**
 * Tracks a stable full-screen baseline height per orientation so iOS 16–26
 * Safari (where window.innerHeight can shrink alongside visualViewport) still
 * detects the software keyboard reliably, while keeping Home-Screen PWAs
 * full-bleed (100% height, zero bottom gap) when the keyboard is closed.
 */
export function useVisualViewport(): VisualViewportState {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;
    let rafId = 0;
    let caretTimers: number[] = [];
    let focusTimers: number[] = [];
    let tinyRetryTimer: number | null = null;
    const orientationTimers: number[] = [];
    const activeCaretElements = new WeakSet<HTMLElement>();
    let lastKbOpen = false;
    let lastVvHeight = 0;
    let lastVvOffsetTop = 0;
    let lastIsLandscape = window.innerWidth > window.innerHeight;
    let lastWindowWidth = window.innerWidth;
    let baselineHeight = Math.max(
      window.innerHeight,
      vv ? Math.round(vv.height) : 0
    );

    // Forces iOS Safari / WKWebView to re-anchor the native blue text caret
    // after `--vvh` / `--vvt` or chat mount shifts the composer above the keyboard.
    // Only touches paddingTop momentarily (never alters selection or scrollTop so
    // active typing and multi-line drafts can never be corrupted or jumped).
    const realignFocusedCaret = () => {
      const el = document.activeElement;
      if (
        !(el instanceof HTMLTextAreaElement) &&
        !(
          el instanceof HTMLInputElement &&
          !["file", "checkbox", "radio", "button", "submit"].includes(el.type)
        )
      ) {
        return;
      }
      if (activeCaretElements.has(el)) return;
      activeCaretElements.add(el);
      try {
        const prevPadTop = el.style.paddingTop;
        const computedPadTop = parseFloat(window.getComputedStyle(el).paddingTop) || 0;
        el.style.paddingTop = `${computedPadTop + 0.5}px`;
        requestAnimationFrame(() => {
          try {
            el.style.paddingTop = prevPadTop;
          } finally {
            activeCaretElements.delete(el);
          }
        });
      } catch {
        activeCaretElements.delete(el);
      }
    };

    const scheduleCaretRealign = () => {
      for (const id of caretTimers) window.clearTimeout(id);
      caretTimers = [];
      requestAnimationFrame(realignFocusedCaret);
      for (const delay of [100, 260, 450, 680]) {
        caretTimers.push(window.setTimeout(realignFocusedCaret, delay));
      }
    };

    const resetViewportZoomIfNeeded = () => {
      if (vv && Math.abs((vv.scale || 1) - 1) > 0.02) {
        const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
        if (meta) {
          meta.setAttribute(
            "content",
            "width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover"
          );
        }
      }
      if (window.scrollX !== 0 || window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
    };

    const forceWebKitRepaint = () => {
      // iOS standalone PWAs on foldables (e.g. iPhone Duo) can leave the WKWebView
      // compositor surface blank/black after switching between cover and inner displays
      // until a real layout/paint pass is nudged.
      const shell = document.querySelector<HTMLElement>(".app-shell");
      if (!shell) return;
      shell.style.transform = "translateZ(0)";
      void shell.offsetHeight;
      requestAnimationFrame(() => {
        shell.style.transform = "";
      });
    };

    const syncNow = () => {
      rafId = 0;
      const isLandscape = window.innerWidth > window.innerHeight;
      const rawVvHeight = vv ? Math.round(vv.height) : window.innerHeight;
      const vvHeight = rawVvHeight > 0 ? rawVvHeight : window.innerHeight;
      const vvOffsetTop = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
      const focused = isTextInputFocused();

      root.classList.toggle("input-focused", focused);

      // Guard against transient 0 / tiny viewport heights emitted mid-fold/unfold on iOS:
      // never collapse `.app-shell` to 0px via `kb-open` / `--vvh` (use 80px so compact
      // foldable outer displays with open keyboard ~140-180px still activate `kb-open`).
      if (vvHeight < 80) {
        lastKbOpen = false;
        setKeyboardOpen(false);
        root.classList.remove("kb-open");
        root.classList.remove("input-focused");
        root.style.setProperty("--vvh", "100%");
        root.style.setProperty("--vvt", "0px");
        if (tinyRetryTimer !== null) window.clearTimeout(tinyRetryTimer);
        tinyRetryTimer = window.setTimeout(() => {
          tinyRetryTimer = null;
          scheduleSync();
        }, 140);
        return;
      }

      // Immediately reset baseline when orientation changes OR a foldable (iPhone Duo)
      // folds/unfolds between outer and inner displays so a shorter cover display is never
      // mistaken for an open keyboard.
      const widthJumped = Math.abs(window.innerWidth - lastWindowWidth) > 40;
      if (isLandscape !== lastIsLandscape || widthJumped) {
        lastIsLandscape = isLandscape;
        lastWindowWidth = window.innerWidth;
        if (!focused) {
          baselineHeight = Math.max(window.innerHeight, vvHeight);
        }
        resetViewportZoomIfNeeded();
        if (widthJumped) {
          for (const id of orientationTimers) window.clearTimeout(id);
          orientationTimers.length = 0;
          forceWebKitRepaint();
          for (const delay of [120, 320, 600]) {
            orientationTimers.push(
              window.setTimeout(() => {
                lastIsLandscape = window.innerWidth > window.innerHeight;
                lastWindowWidth = window.innerWidth;
                if (!isTextInputFocused()) {
                  baselineHeight = Math.max(window.innerHeight, vv ? Math.round(vv.height) : 0);
                }
                resetViewportZoomIfNeeded();
                forceWebKitRepaint();
                scheduleSync();
              }, delay)
            );
          }
        }
      } else if (!focused) {
        // Update baseline only when no text input is focused (keyboard closed)
        baselineHeight = Math.max(window.innerHeight, vvHeight);
      }

      const delta = baselineHeight - vvHeight;
      // Require an editable input to be focused so shrinking a desktop/iPad window
      // without opening a software keyboard never hides the tabbar or composer bars.
      const kbOpen = vvHeight >= 80 && focused && delta > 60;

      setKeyboardOpen(kbOpen);
      root.classList.toggle("kb-open", kbOpen);

      if (kbOpen) {
        root.style.setProperty("--vvh", `${vvHeight}px`);
        root.style.setProperty("--vvt", `${vvOffsetTop}px`);
      } else {
        root.style.setProperty("--vvh", "100%");
        root.style.setProperty("--vvt", "0px");
      }

      if (
        kbOpen !== lastKbOpen ||
        (kbOpen && (vvHeight !== lastVvHeight || vvOffsetTop !== lastVvOffsetTop))
      ) {
        const openedNow = kbOpen && !lastKbOpen;
        lastKbOpen = kbOpen;
        lastVvHeight = vvHeight;
        lastVvOffsetTop = vvOffsetTop;
        window.dispatchEvent(
          new CustomEvent("hp:viewport-change", {
            detail: { keyboardOpen: kbOpen, openedNow, height: vvHeight },
          })
        );
        if (kbOpen && focused) {
          scheduleCaretRealign();
        }
      }

      if (window.scrollX !== 0 || window.scrollY !== 0) {
        window.scrollTo(0, 0);
        if (kbOpen && focused) {
          scheduleCaretRealign();
        }
      }
    };

    const scheduleSync = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(syncNow);
    };

    // Turned while typing: the visible height is what the keyboard leaves over, so the full height comes from
    // the screen (iOS never swaps screen.width/height), otherwise the text field ends up behind the keyboard.
    const baselineAfterTurn = () => {
      const visible = Math.max(window.innerHeight, vv ? Math.round(vv.height) : 0);
      if (!isTextInputFocused()) return visible;
      const landscape = window.matchMedia?.("(orientation: landscape)").matches ?? window.innerWidth > window.innerHeight;
      const { width, height } = window.screen;
      return Math.max(visible, landscape ? Math.min(width, height) : Math.max(width, height));
    };
    const handleOrientation = () => {
      for (const id of orientationTimers) window.clearTimeout(id);
      orientationTimers.length = 0;
      lastIsLandscape = window.innerWidth > window.innerHeight;
      baselineHeight = baselineAfterTurn();
      resetViewportZoomIfNeeded();
      scheduleSync();
      for (const delay of [120, 300, 500]) {
        orientationTimers.push(
          window.setTimeout(() => {
            lastIsLandscape = window.innerWidth > window.innerHeight;
            baselineHeight = baselineAfterTurn();
            resetViewportZoomIfNeeded();
            scheduleSync();
          }, delay)
        );
      }
    };

    const handleFocusChange = () => {
      for (const id of focusTimers) window.clearTimeout(id);
      focusTimers = [];
      scheduleSync();
      if (isTextInputFocused()) {
        scheduleCaretRealign();
      }
      for (const delay of [100, 260, 450]) {
        focusTimers.push(window.setTimeout(scheduleSync, delay));
      }
    };

    const resumeTimers: number[] = [];
    const handleResume = () => {
      if (document.visibilityState !== "visible") return;
      for (const id of resumeTimers) window.clearTimeout(id);
      resumeTimers.length = 0;
      resetViewportZoomIfNeeded();
      forceWebKitRepaint();
      if (!isTextInputFocused()) {
        baselineHeight = Math.max(window.innerHeight, vv ? Math.round(vv.height) : 0);
      }
      scheduleSync();
      for (const delay of [120, 320]) {
        resumeTimers.push(
          window.setTimeout(() => {
            resetViewportZoomIfNeeded();
            forceWebKitRepaint();
            if (!isTextInputFocused()) {
              baselineHeight = Math.max(window.innerHeight, vv ? Math.round(vv.height) : 0);
            }
            scheduleSync();
          }, delay)
        );
      }
    };

    syncNow();

    if (vv) {
      vv.addEventListener("resize", scheduleSync);
      vv.addEventListener("scroll", scheduleSync);
    }
    window.addEventListener("resize", scheduleSync);
    window.addEventListener("orientationchange", handleOrientation);
    screen.orientation?.addEventListener?.("change", handleOrientation);
    window.addEventListener("focusin", handleFocusChange);
    window.addEventListener("focusout", handleFocusChange);
    document.addEventListener("visibilitychange", handleResume);
    window.addEventListener("pageshow", handleResume);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (tinyRetryTimer !== null) window.clearTimeout(tinyRetryTimer);
      for (const id of orientationTimers) window.clearTimeout(id);
      for (const id of resumeTimers) window.clearTimeout(id);
      for (const id of caretTimers) window.clearTimeout(id);
      for (const id of focusTimers) window.clearTimeout(id);
      if (vv) {
        vv.removeEventListener("resize", scheduleSync);
        vv.removeEventListener("scroll", scheduleSync);
      }
      window.removeEventListener("resize", scheduleSync);
      window.removeEventListener("orientationchange", handleOrientation);
      screen.orientation?.removeEventListener?.("change", handleOrientation);
      window.removeEventListener("focusin", handleFocusChange);
      window.removeEventListener("focusout", handleFocusChange);
      document.removeEventListener("visibilitychange", handleResume);
      window.removeEventListener("pageshow", handleResume);
      root.classList.remove("kb-open");
      root.classList.remove("input-focused");
    };
  }, []);

  return { keyboardOpen };
}
