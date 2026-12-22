import { useState, useSyncExternalStore } from "react";

type Update = string | ((current: string) => string);

/** The text being typed. It lives outside the chat's state so a keystroke redraws the input field, not every message. */
export interface ComposerText {
  get: () => string;
  set: (next: Update) => void;
  hasText: () => boolean;
  subscribe: (listener: () => void) => () => void;
}

export function createComposerText(initial = ""): ComposerText {
  let text = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => text,
    hasText: () => text.trim() !== "",
    set: (next) => {
      const value = typeof next === "function" ? next(text) : next;
      if (value === text) return;
      text = value;
      for (const listener of [...listeners]) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The chat itself only redraws when the field turns from empty to filled or back (send button, suggestions). */
export function useComposerText(initial: () => string) {
  const [composer] = useState(() => createComposerText(initial()));
  const hasText = useSyncExternalStore(composer.subscribe, composer.hasText);
  return { composer, hasText, setInput: composer.set };
}
