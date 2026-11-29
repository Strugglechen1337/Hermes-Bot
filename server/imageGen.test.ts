import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildImagePrompt, cleanSubject, stylesFor } from "../shared/imageStyles.js";
import { findImageFile, isInsideHermesHome, parseMediaPath } from "./imageGen.js";

describe("image generation helpers", () => {
  it("parses the MEDIA line and ignores anything else", () => {
    expect(parseMediaPath("ok\nMEDIA:/home/x/.hermes/cache/generated/images/a_b.png\n")).toBe(
      "/home/x/.hermes/cache/generated/images/a_b.png"
    );
    expect(parseMediaPath("MEDIA:/etc/passwd")).toBeNull();
    expect(parseMediaPath("Das darf ich nicht erzeugen.")).toBeNull();
  });

  it("accepts only files inside the Hermes home", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "hp-home-"));
    const inside = path.join(home, "a.png");
    const outside = path.join(os.tmpdir(), `hp-out-${Date.now()}.png`);
    fs.writeFileSync(inside, "x");
    fs.writeFileSync(outside, "x");
    expect(isInsideHermesHome(inside, home)).toBe(true);
    expect(isInsideHermesHome(outside, home)).toBe(false);
    expect(isInsideHermesHome(path.join(home, "missing.png"), home)).toBe(false);
  });

  it("builds prompts only for styles that fit the kind and cleans the free text", () => {
    expect(buildImagePrompt("avatar", "cyberpunk", "", 0)).toContain("image_generate");
    expect(buildImagePrompt("background", "women-bikini", "", 0)).toBeNull();
    expect(buildImagePrompt("avatar", "nope", "", 0)).toBeNull();
    expect(buildImagePrompt("background", "cyberpunk", "", 0)).toContain('aspect_ratio="portrait"');
    expect(cleanSubject("a\nb\u0000   c".padEnd(300, "x")).length).toBe(120);
    expect(stylesFor("background").map((s) => s.id)).toContain("cyberpunk");
    expect(stylesFor("avatar").map((s) => s.id)).toContain("women-bikini");
  });

  it("rejects odd file names", () => {
    expect(findImageFile("../../etc/passwd")).toBeNull();
    expect(findImageFile("0123456789abcdef-9")).toBeNull();
  });
});

import { hasCodexImageProvider } from "./imageGen.js";
import { hermesConfigMembers } from "./appBackup.js";

describe("update safety", () => {
  it("recognises the Codex image provider setting", () => {
    expect(hasCodexImageProvider("model:\n  x: 1\nimage_gen:\n  provider: openai-codex\nother: 1\n")).toBe(true);
    expect(hasCodexImageProvider("image_gen:\n  provider: fal\n")).toBe(false);
    expect(hasCodexImageProvider("model:\n  provider: openai-codex\n")).toBe(false);
  });

  it("backs up bot settings but never credentials", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "hp-hh-"));
    fs.mkdirSync(path.join(home, "profiles", "mia", "assets"), { recursive: true });
    for (const f of ["config.yaml", "auth.json", ".env", "profiles/mia/config.yaml", "profiles/mia/SOUL.md", "profiles/mia/auth.json"]) {
      fs.writeFileSync(path.join(home, f), "x");
    }
    expect(hermesConfigMembers(home).sort()).toEqual(
      ["config.yaml", "profiles/mia/SOUL.md", "profiles/mia/assets", "profiles/mia/config.yaml"].sort()
    );
  });
});
