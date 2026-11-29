import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { changeMemory, parseMemory, readMemory, serializeMemory } from "./botMemory.js";

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hp-mem-"));
  const dir = path.join(home, "profiles", "emma", "memories");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "MEMORY.md"), "Eins\n§\nZwei mit\nzwei Zeilen\n§\nDrei");
  fs.writeFileSync(path.join(dir, "USER.md"), "Mag Tee");
  return { home, dir, backups: path.join(home, "bk") };
}

describe("bot memory", () => {
  it("parses and writes Hermes' § format", () => {
    expect(parseMemory("A\n§\nB \n§\n\n§\n")).toEqual(["A", "B"]);
    expect(serializeMemory(["A", "B"])).toBe("A\n§\nB");
    expect(parseMemory(serializeMemory(["Zeile 1\nZeile 2", "B"]))).toEqual(["Zeile 1\nZeile 2", "B"]);
  });

  it("lists both files and nothing for unknown or unsafe profiles", () => {
    const { home } = setup();
    expect(readMemory("emma", home)).toEqual({ memory: ["Eins", "Zwei mit\nzwei Zeilen", "Drei"], user: ["Mag Tee"] });
    expect(readMemory("nobody", home)).toBeNull();
    expect(readMemory("../x", home)).toBeNull();
  });

  it("removes one entry, keeps a backup of the old file, and ignores an entry that is already gone", () => {
    const { home, dir, backups } = setup();
    expect(changeMemory("emma", "memory", { action: "remove", text: "Zwei mit\nzwei Zeilen" }, { home, backupDir: backups })).toBe(true);
    expect(fs.readFileSync(path.join(dir, "MEMORY.md"), "utf8")).toBe("Eins\n§\nDrei");
    expect(fs.readdirSync(backups)).toHaveLength(1);
    expect(fs.readFileSync(path.join(backups, fs.readdirSync(backups)[0]), "utf8")).toContain("Zwei mit");
    expect(changeMemory("emma", "memory", { action: "remove", text: "Zwei mit\nzwei Zeilen" }, { home, backupDir: backups })).toBe(false);
  });

  it("empties a file on request and leaves the other one alone", () => {
    const { home, dir, backups } = setup();
    expect(changeMemory("emma", "user", { action: "clear" }, { home, backupDir: backups })).toBe(true);
    expect(fs.readFileSync(path.join(dir, "USER.md"), "utf8")).toBe("");
    expect(parseMemory(fs.readFileSync(path.join(dir, "MEMORY.md"), "utf8"))).toHaveLength(3);
  });
});

describe("adding an entry", () => {
  it("appends in Hermes' format, backs up the old file, and refuses duplicates, empty text and overflow", () => {
    const { home, dir, backups } = setup();
    expect(changeMemory("emma", "user", { action: "add", text: "  Größe 52/54  " }, { home, backupDir: backups })).toBe("ok");
    expect(fs.readFileSync(path.join(dir, "USER.md"), "utf8")).toBe("Mag Tee\n§\nGröße 52/54");
    expect(fs.readdirSync(backups)).toHaveLength(1);
    expect(changeMemory("emma", "user", { action: "add", text: "Größe 52/54" }, { home, backupDir: backups })).toBe("duplicate");
    expect(changeMemory("emma", "user", { action: "add", text: "   " }, { home, backupDir: backups })).toBe("invalid");
    expect(changeMemory("emma", "user", { action: "add", text: "x".repeat(401) }, { home, backupDir: backups })).toBe("invalid");
    for (let i = 0; i < 3; i++) changeMemory("emma", "user", { action: "add", text: `${i}`.repeat(390) }, { home, backupDir: backups });
    expect(changeMemory("emma", "user", { action: "add", text: "noch einer".padEnd(380, "z") }, { home, backupDir: backups })).toBe("full");
  });

  it("creates the file for a bot that never saved anything, and strips a stray delimiter line", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "hp-mem2-"));
    fs.mkdirSync(path.join(home, "profiles", "neu"), { recursive: true });
    const backups = path.join(home, "bk");
    expect(changeMemory("neu", "user", { action: "add", text: "Zeile 1\n§\nZeile 2" }, { home, backupDir: backups })).toBe("ok");
    expect(parseMemory(fs.readFileSync(path.join(home, "profiles", "neu", "memories", "USER.md"), "utf8"))).toEqual(["Zeile 1\nZeile 2"]);
    expect(changeMemory("nobody", "user", { action: "add", text: "x" }, { home, backupDir: backups })).toBe("missing");
  });
});
