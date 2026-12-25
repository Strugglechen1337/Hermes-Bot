import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AUTONOMOUS_GUIDANCE_HEADING } from "../shared/botAutonomy.js";
import { syncGuidanceToAllProfiles } from "./guidanceSync.js";

describe("syncGuidanceToAllProfiles", () => {
  it("updates old SOUL.md files once and keeps a backup", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "hp-sync-"));
    const dir = path.join(home, "profiles", "alex");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "SOUL.md"), "# Alex\n\nHallo.");
    expect(syncGuidanceToAllProfiles(home)).toEqual(["alex"]);
    const soul = fs.readFileSync(path.join(dir, "SOUL.md"), "utf8");
    expect(soul).toContain("# Alex");
    expect(soul).toContain(AUTONOMOUS_GUIDANCE_HEADING);
    expect(fs.readFileSync(path.join(dir, "SOUL.md.pocket-bak"), "utf8")).toBe("# Alex\n\nHallo.");
    expect(syncGuidanceToAllProfiles(home)).toEqual([]);
  });
  it("tells a private bot that it is private, and takes it back", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "hp-sync-"));
    for (const name of ["alex", "privat"]) {
      fs.mkdirSync(path.join(home, "profiles", name), { recursive: true });
      fs.writeFileSync(path.join(home, "profiles", name, "SOUL.md"), `# ${name}\n\n## Ende\nBleibt.`);
    }
    const soul = (name: string) => fs.readFileSync(path.join(home, "profiles", name, "SOUL.md"), "utf8");
    const isPrivate = (name: string) => name === "privat";
    syncGuidanceToAllProfiles(home, isPrivate);
    expect(soul("privat").match(/Du bist ein privater Bot\./g)).toHaveLength(1);
    expect(soul("alex")).not.toContain("Du bist ein privater Bot.");
    expect(syncGuidanceToAllProfiles(home, isPrivate)).toEqual([]);
    expect(syncGuidanceToAllProfiles(home, () => false)).toEqual(["privat"]);
    expect(soul("privat")).not.toContain("Du bist ein privater Bot.");
    expect(soul("privat")).toContain("## Ende\nBleibt.");
  });
  it("tolerates a missing profiles folder", () => {
    expect(syncGuidanceToAllProfiles(path.join(os.tmpdir(), "hp-none-xyz"))).toEqual([]);
  });
});
