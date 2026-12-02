import { describe, expect, it } from "vitest";
import { shouldSubmitComposerOnKeyDown } from "./composerKeys";

describe("shouldSubmitComposerOnKeyDown", () => {
  it("submits on plain Enter on desktop, inserts newline on Shift+Enter", () => {
    expect(shouldSubmitComposerOnKeyDown({ key: "Enter" }, true)).toBe(true);
    expect(shouldSubmitComposerOnKeyDown({ key: "Enter", shiftKey: true }, true)).toBe(false);
    expect(shouldSubmitComposerOnKeyDown({ key: "Enter", altKey: true }, true)).toBe(false);
  });

  it("inserts newline on plain Enter on mobile touch devices", () => {
    expect(shouldSubmitComposerOnKeyDown({ key: "Enter" }, false)).toBe(false);
    expect(shouldSubmitComposerOnKeyDown({ key: "Enter", shiftKey: true }, false)).toBe(false);
  });

  it("always submits on Ctrl+Enter or Cmd+Enter, and ignores IME composing", () => {
    expect(shouldSubmitComposerOnKeyDown({ key: "Enter", ctrlKey: true }, false)).toBe(true);
    expect(shouldSubmitComposerOnKeyDown({ key: "Enter", metaKey: true }, false)).toBe(true);
    expect(
      shouldSubmitComposerOnKeyDown({ key: "Enter", nativeEvent: { isComposing: true } }, true)
    ).toBe(false);
    expect(shouldSubmitComposerOnKeyDown({ key: "a" }, true)).toBe(false);
  });
});
