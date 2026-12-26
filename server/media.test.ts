import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listProfileMediaFiles, resolveSafeMediaFile } from "./media.js";

const tempDirs: string[] = [];

function makeTempHermesHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-media-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("resolveSafeMediaFile", () => {
  it("allows generated images and media inside HERMES_HOME profile cache", () => {
    const hermesHome = makeTempHermesHome();
    const scratchDir = path.join(hermesHome, "profiles", "anna-coding", "cache", "scratch");
    fs.mkdirSync(scratchDir, { recursive: true });
    const imgPath = path.join(scratchDir, "anime-charakter.png");
    fs.writeFileSync(imgPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

    const res = resolveSafeMediaFile(imgPath, { hermesHome });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.mime).toBe("image/png");
      expect(res.filename).toBe("anime-charakter.png");
      expect(res.forceAttachment).toBe(false);
    }
  });

  it("blocks secrets, config files, databases, and path traversal outside allowed roots", () => {
    const hermesHome = makeTempHermesHome();
    const profDir = path.join(hermesHome, "profiles", "anna-coding");
    const logsDir = path.join(profDir, "logs");
    fs.mkdirSync(logsDir, { recursive: true });

    const envFile = path.join(profDir, ".env");
    const cfgFile = path.join(profDir, "config.yaml");
    const logFile = path.join(logsDir, "debug.txt");
    fs.writeFileSync(envFile, "SECRET=1\n");
    fs.writeFileSync(cfgFile, "model: gpt-5\n");
    fs.writeFileSync(logFile, "sensitive log\n");

    expect(resolveSafeMediaFile(envFile, { hermesHome }).ok).toBe(false);
    expect(resolveSafeMediaFile(cfgFile, { hermesHome }).ok).toBe(false);
    expect(resolveSafeMediaFile(logFile, { hermesHome }).ok).toBe(false);
    expect(resolveSafeMediaFile("relative/file.png", { hermesHome }).ok).toBe(false);
  });

  it("blocks login material by name anywhere in the Hermes home, but not ordinary files", () => {
    const hermesHome = makeTempHermesHome();
    const shared = path.join(hermesHome, "shared");
    const snapshots = path.join(hermesHome, "state-snapshots", "20261209-pre-update");
    fs.mkdirSync(shared, { recursive: true });
    fs.mkdirSync(snapshots, { recursive: true });
    const blocked = [
      path.join(hermesHome, "google_token.json"),
      path.join(hermesHome, "google_client_secret.json"),
      path.join(hermesHome, "google_oauth_pending.json"),
      path.join(shared, "nous_auth.json"),
      path.join(shared, "credentials.json"),
      path.join(shared, "passwoerter.txt"),
      path.join(snapshots, "notes.md"),
    ];
    for (const file of blocked) {
      fs.writeFileSync(file, "{}\n");
      expect(resolveSafeMediaFile(file, { hermesHome }).ok, path.basename(file)).toBe(false);
    }
    const allowed = [path.join(shared, "foto-markt.png"), path.join(shared, "einkaufsliste.md")];
    for (const file of allowed) {
      fs.writeFileSync(file, "x");
      expect(resolveSafeMediaFile(file, { hermesHome }).ok, path.basename(file)).toBe(true);
    }
  });

  it("forces attachment disposition on HTML/SVG files so scripts never execute on origin", () => {
    const hermesHome = makeTempHermesHome();
    const outDir = path.join(hermesHome, "profiles", "anna-coding", "workspace");
    fs.mkdirSync(outDir, { recursive: true });
    const htmlFile = path.join(outDir, "preview.html");
    fs.writeFileSync(htmlFile, "<script>alert(1)</script>");

    const res = resolveSafeMediaFile(htmlFile, { hermesHome });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.forceAttachment).toBe(true);
    }
  });

  it("lists generated media files for a profile sorted newest-first while excluding secrets", () => {
    const hermesHome = makeTempHermesHome();
    const scratchDir = path.join(hermesHome, "profiles", "anna-coding", "cache", "scratch");
    const logsDir = path.join(hermesHome, "profiles", "anna-coding", "logs");
    fs.mkdirSync(scratchDir, { recursive: true });
    fs.mkdirSync(logsDir, { recursive: true });

    const imgPath = path.join(scratchDir, "anime-charakter.png");
    fs.writeFileSync(imgPath, Buffer.alloc(128, 1));
    fs.writeFileSync(path.join(logsDir, "secret.txt"), Buffer.alloc(128, 2));

    const items = listProfileMediaFiles("anna-coding", { hermesHome });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      filename: "anime-charakter.png",
      kind: "image",
      mime: "image/png",
    });
  });

  it("leaves Hermes' own cache files out, but keeps documents and pictures", () => {
    const hermesHome = makeTempHermesHome();
    const profile = path.join(hermesHome, "profiles", "mika");
    const put = (rel: string) => {
      const file = path.join(profile, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.alloc(128, 1));
    };
    const shown = [
      "cache/direkt.png",
      "cache/documents/angebot.txt",
      "cache/documents/export.json",
      "cache/generated/bild.png",
      "cache/scratch/bericht.html",
      "workspace/browser/notiz.md",
      "workspace/daten.json",
    ];
    const hidden = [
      "cache/catalog.json",
      "cache/hinweis.txt",
      "cache/browser/seite.png",
      "cache/pruned/call_1.json",
      "cache/scratch/einstellungen.json",
      "cache/spillover/ausgabe.txt",
      "cache/uv/paket/LICENSE.txt",
      "cache/web/seite.md",
    ];
    [...shown, ...hidden].forEach(put);
    expect(listProfileMediaFiles("mika", { hermesHome }).map((i) => i.filename).sort()).toEqual(
      shown.map((f) => path.basename(f)).sort()
    );
  });

  it("finds the newest file even among several hundred", () => {
    const hermesHome = makeTempHermesHome();
    const dir = path.join(hermesHome, "profiles", "mika", "workspace");
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < 300; i++) {
      const file = path.join(dir, `bild-${String(i).padStart(3, "0")}.png`);
      fs.writeFileSync(file, Buffer.alloc(64, 1));
      fs.utimesSync(file, 1_700_000_000 + i, 1_700_000_000 + i);
    }
    const items = listProfileMediaFiles("mika", { hermesHome, limit: 2 });
    expect(items.map((i) => i.filename)).toEqual(["bild-299.png", "bild-298.png"]);
  });
});

describe("shared folder files", () => {
  it("serves files a bot filed in the shared folder but never its trash", () => {
    const shared = makeTempHermesHome();
    const prev = process.env.HERMES_POCKET_SHARED_DIR;
    process.env.HERMES_POCKET_SHARED_DIR = shared;
    try {
      fs.mkdirSync(path.join(shared, "Recherche"), { recursive: true });
      fs.mkdirSync(path.join(shared, ".papierkorb"), { recursive: true });
      fs.writeFileSync(path.join(shared, "Recherche", "vergleich.md"), "# ok");
      fs.writeFileSync(path.join(shared, ".papierkorb", "alt.md"), "# weg");
      const ok = resolveSafeMediaFile(path.join(shared, "Recherche", "vergleich.md"), { hermesHome: "/nonexistent-home" });
      expect(ok.ok).toBe(true);
      const trash = resolveSafeMediaFile(path.join(shared, ".papierkorb", "alt.md"), { hermesHome: "/nonexistent-home" });
      expect(trash.ok).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.HERMES_POCKET_SHARED_DIR;
      else process.env.HERMES_POCKET_SHARED_DIR = prev;
    }
  });
});
