import { describe, expect, it } from "vitest";
import { extractPastedImages, shouldSubmitComposerOnKeyDown } from "./composerKeys";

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

describe("extractPastedImages", () => {
  it("extracts image files from clipboard items and ignores plain text", () => {
    const png = new File(["img"], "image.png", { type: "image/png" });
    const files = extractPastedImages({
      items: [
        { kind: "string", type: "text/plain", getAsFile: () => null },
        { kind: "file", type: "image/png", getAsFile: () => png },
      ],
    });
    expect(files).toHaveLength(1);
    expect(files[0].type).toBe("image/png");
    expect(files[0].name).toMatch(/^bild-\d+\.png$/);
  });

  it("falls back to clipboardData.files when items is empty", () => {
    const jpg = new File(["jpg"], "photo.jpg", { type: "image/jpeg" });
    const txt = new File(["hi"], "note.txt", { type: "text/plain" });
    const files = extractPastedImages({ files: [txt, jpg] });
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe("photo.jpg");
  });
});
