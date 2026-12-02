/**
 * Desktop vs. mobile Enter-key behavior for chat composers:
 * - Desktop (fine pointer + hover, e.g. PC/Mac browser): Enter sends, Shift+Enter inserts a newline.
 * - Mobile / touch (iPhone, Android): Enter inserts a newline; send button sends.
 * - Cmd/Ctrl+Enter always sends on any platform.
 * - IME composition events never trigger send.
 */

export function isDesktopKeyboardEnvironment(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

export interface ComposerKeyLike {
  key: string;
  shiftKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  nativeEvent?: { isComposing?: boolean };
}

export function shouldSubmitComposerOnKeyDown(
  e: ComposerKeyLike,
  isDesktop: boolean = isDesktopKeyboardEnvironment()
): boolean {
  if (e.key !== "Enter") return false;
  if (e.nativeEvent?.isComposing) return false;
  if (e.metaKey || e.ctrlKey) return true;
  if (isDesktop && !e.shiftKey && !e.altKey) return true;
  return false;
}
