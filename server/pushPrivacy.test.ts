import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isPushPreviewHidden, maskPushBody } from "./pushPrivacy.js";

describe("push preview privacy", () => {
  it("masks bot and group message text only when the user chose to, never app notices", () => {
    expect(maskPushBody({ body: "Dein Konto: 42 €", bot: "mia" }, true)).toBe("Neue Nachricht");
    expect(maskPushBody({ body: "Mia: Hallo", url: "/?tab=groups&room=abc" }, true)).toBe("Neue Nachricht");
    expect(maskPushBody({ body: "Dein Konto: 42 €", bot: "mia" }, false)).toBe("Dein Konto: 42 €");
    expect(maskPushBody({ body: "Der Dienst wurde neu gestartet." }, true)).toBe("Der Dienst wurde neu gestartet.");
  });
  it("reads the setting from the preferences file and defaults to showing text", () => {
    process.env.PUSH_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "hp-priv-"));
    expect(isPushPreviewHidden()).toBe(false);
    fs.writeFileSync(path.join(process.env.PUSH_DATA_DIR, "ui-preferences.json"), JSON.stringify({ hidePushPreview: true }));
    expect(isPushPreviewHidden()).toBe(true);
  });
});
