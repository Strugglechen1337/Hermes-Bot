import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildImagePrompt, cleanSubject, randomLooks, stylesFor } from "../shared/imageStyles.js";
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

  it("lets nothing but the user's text count in the own style", () => {
    const text = "Roboter mit Kochmütze ".repeat(10).trim();
    for (const kind of ["avatar", "group", "background"] as const) {
      const prompt = buildImagePrompt(kind, "own", text, 1, "copper red hair")!;
      expect(prompt).toContain(`"${text}"`);
      expect(prompt).not.toMatch(/copper red|Style:|profile picture|wallpaper|different colour palette/);
      expect(prompt).toContain("MEDIA:<absolute path");
      expect(stylesFor(kind).at(-1)?.label).toBe("Eigener");
    }
    expect(buildImagePrompt("avatar", "own", "  ", 0)).toBeNull();
    expect(buildImagePrompt("avatar", "own", 'ein "Test"', 0)).toContain("\"ein 'Test'\"");
    expect(buildImagePrompt("avatar", "own", "x".repeat(900), 0)).not.toContain("x".repeat(501));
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

import { redactConfigSecrets } from "./appBackup.js";

describe("config backup redaction", () => {
  it("blanks credential-like values and keeps everything else", () => {
    const cfg = [
      "model:",
      "  default: gpt-5",
      "providers:",
      "  custom:",
      "    api: http://127.0.0.1:11434/v1",
      "    api_key: sk-live-123",
      "    OPENAI_API_KEY: abc",
      "  - token: t0k3n # note",
      "auth:",
      "  password: hunter2",
      "  max_tokens: 4096",
    ].join("\n");
    const out = redactConfigSecrets(cfg);
    expect(out).not.toContain("sk-live-123");
    expect(out).not.toContain("hunter2");
    expect(out).not.toContain("t0k3n");
    expect(out).toContain("default: gpt-5");
    expect(out).toContain("max_tokens: 4096");
    expect(out).toContain("api: http://127.0.0.1:11434/v1");
    expect(out).toContain('api_key: "<redacted>"');
  });
});

describe("the people in profile pictures", () => {
  const part = (look: string, i: number) => look.split(", ")[i];

  it("differ within one round and from round to round", () => {
    for (let round = 0; round < 50; round++) {
      const looks = randomLooks("women-bikini", 4);
      const colours = looks.map((l) => l.split(" hair (")[0]);
      expect(new Set(colours).size).toBe(4);
      expect(looks.every((l) => l.endsWith("age mid twenties, slim figure"))).toBe(true);
      expect(new Set(looks.map((l) => part(l, 1))).size).toBe(4);
      expect(looks.join()).not.toMatch(/beard|moustache|teen/);
    }
    expect(new Set(Array.from({ length: 50 }, () => randomLooks("anime", 1)[0])).size).toBeGreaterThan(40);
    expect(randomLooks("anime", 1)[0]).toContain("or mid twenties with a slim figure for a woman");
    const faces = Array.from({ length: 200 }, () => randomLooks("women-bikini", 1)[0].match(/face .+(?=, age)/)![0]);
    expect(new Set(faces).size).toBeGreaterThan(180);
    const men = randomLooks("men", 4);
    expect(men.join()).not.toContain("slim");
    expect(new Set(men.map((l) => l.match(/age ([^,]+),/)![1])).size).toBe(4);
    expect(men[0]).toMatch(/shaven|stubble|beard|moustache/);
  });

  it("follow what the user typed, and only profile pictures get one", () => {
    const look = "copper red hair";
    expect(buildImagePrompt("avatar", "women-bikini", "", 0, look)).toContain(look);
    expect(buildImagePrompt("avatar", "women-bikini", "", 0, look)).not.toContain("the description wins");
    expect(buildImagePrompt("avatar", "women-bikini", "schwarze Haare", 0, look)).toMatch(/schwarze Haare.*the description wins/);
    expect(buildImagePrompt("avatar", "women-bikini", "x", 0, look)).toContain("always clearly an adult");
    expect(buildImagePrompt("group", "anime", "Team", 0, look)).not.toContain(look);
    expect(buildImagePrompt("background", "space", "", 0, look)).not.toContain(look);
  });
});
