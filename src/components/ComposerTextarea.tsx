import React, { useImperativeHandle, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { ComposerText } from "../lib/composerText";

interface Props extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> {
  composer: ComposerText;
}

/** The chat's input field: grows with its text and redraws alone while typing. */
export const ComposerTextarea = React.forwardRef<HTMLTextAreaElement, Props>(({ composer, ...rest }, ref) => {
  const own = useRef<HTMLTextAreaElement | null>(null);
  const text = useSyncExternalStore(composer.subscribe, composer.get);
  useImperativeHandle(ref, () => own.current as HTMLTextAreaElement);
  useLayoutEffect(() => {
    const el = own.current;
    if (!el) return;
    el.style.height = "auto";
    if (text) el.style.height = `${Math.min(124, el.scrollHeight)}px`;
  }, [text]);
  return (
    <textarea
      {...rest}
      ref={own}
      className="composer-input"
      rows={1}
      enterKeyHint="enter"
      value={text}
      onChange={(e) => composer.set(e.target.value)}
    />
  );
});
ComposerTextarea.displayName = "ComposerTextarea";
