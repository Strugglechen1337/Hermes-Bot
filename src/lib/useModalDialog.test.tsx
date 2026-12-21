// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useModalDialog } from "./useModalDialog";

afterEach(() => cleanup());

function Dialog({ name, onClose, children }: { name: string; onClose: () => void; children?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useModalDialog(true, onClose, ref);
  return createPortal(
    <div ref={ref} role="dialog" aria-modal="true" aria-label={name}>
      <button type="button">{name} eins</button>
      <button type="button">{name} zwei</button>
      {children}
    </div>,
    document.body
  );
}

function App({ onOuter, onInner }: { onOuter?: () => void; onInner?: () => void }) {
  const [outer, setOuter] = useState(false);
  const [inner, setInner] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOuter(true)}>öffnen</button>
      {outer && (
        <Dialog name="Blatt" onClose={() => { onOuter?.(); setOuter(false); }}>
          <button type="button" onClick={() => setInner(true)}>Bild</button>
        </Dialog>
      )}
      {inner && <Dialog name="Bild" onClose={() => { onInner?.(); setInner(false); }} />}
    </>
  );
}

describe("useModalDialog", () => {
  it("moves focus into the dialog and back to the opener when Escape closes it", () => {
    render(<App />);
    const opener = screen.getByText("öffnen");
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "Blatt" }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("closes only the topmost dialog and keeps the app-wide Escape from closing the rest", () => {
    const onOuter = vi.fn();
    const onInner = vi.fn();
    const appWide = vi.fn();
    window.addEventListener("keydown", appWide);
    render(<App onOuter={onOuter} onInner={onInner} />);
    fireEvent.click(screen.getByText("öffnen"));
    const picture = screen.getByText("Bild");
    picture.focus();
    fireEvent.click(picture);
    act(() => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    expect(onInner).toHaveBeenCalledTimes(1);
    expect(onOuter).not.toHaveBeenCalled();
    expect(appWide).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(picture);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onOuter).toHaveBeenCalledTimes(1);
    window.removeEventListener("keydown", appWide);
  });

  it("keeps Tab and Shift+Tab inside the dialog", () => {
    render(<App />);
    fireEvent.click(screen.getByText("öffnen"));
    const buttons = screen.getAllByRole("button").filter((b) => screen.getByRole("dialog").contains(b));
    // jsdom has no layout: offsetParent is null, so mark the buttons as visible for the filter.
    for (const b of buttons) Object.defineProperty(b, "offsetParent", { get: () => document.body });
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    last.focus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });
});
