import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { KEEP_ARCHIVES, getBackupStatus, runBackup, verifyArchive } from "./appBackup.js";

function tmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  onTestFinished(() => {
    if (path.dirname(dir) === path.resolve(os.tmpdir()) && path.basename(dir).startsWith(prefix)) {
      fs.rmSync(dir, {recursive: true, force: true});
    }
  });
  return dir;
}

describe("app backup", () => {
  it("archives app data and the shared folder without its trash, keeps 7, and reports the state", async () => {
    const dir = tmp("hp-bk-");
    const home = tmp("hp-fake-home-");
    const data = path.join(tmp("hp-data-"), ".data");
    const shared = path.join(tmp("hp-shared-"), "hermes-shared");
    fs.mkdirSync(data);
    fs.mkdirSync(path.join(shared, "Belege"), { recursive: true });
    fs.mkdirSync(path.join(shared, ".papierkorb"), { recursive: true });
    fs.writeFileSync(path.join(data, "ui-preferences.json"), "{}");
    fs.writeFileSync(path.join(shared, "Belege", "a.md"), "# beleg");
    fs.writeFileSync(path.join(shared, ".papierkorb", "weg.md"), "# weg");

    fs.writeFileSync(path.join(home, "SOUL.md"), "Testprofil");
    fs.writeFileSync(path.join(home, "config.yaml"), "model: demo\napi_key: fixture-only\n");
    fs.writeFileSync(path.join(shared, "Belege", "bild.bin"), Buffer.from([0, 1, 254, 255]));
    const base = Date.UTC(2026, 10, 1, 3, 0, 0);
    let last = await runBackup({ dir, dataDir: data, sharedDir: shared, hermesHome: home, now: base });
    expect(last.ok, JSON.stringify(last)).toBe(true);
    // The archive was read back: data dir + file, shared dir + Belege + 2 files (trash excluded).
    expect(last.entries).toBeGreaterThanOrEqual(4);
    expect(getBackupStatus(dir).entries).toBe(last.entries);
    // Relative archive names work with both GNU tar and Windows bsdtar.
    const restored = tmp("hp-restore-");
    const restore = (file: string) => execFileSync("tar", ["-xzf", file, "-C", restored], { cwd: dir });
    restore(last.file as string);
    expect(fs.readFileSync(path.join(restored, ".data/ui-preferences.json"), "utf8")).toBe("{}");
    expect(fs.readFileSync(path.join(restored, "hermes-shared/Belege/a.md"), "utf8")).toBe("# beleg");
    expect(fs.readFileSync(path.join(restored, "hermes-shared/Belege/bild.bin"))).toEqual(Buffer.from([0, 1, 254, 255]));
    expect(fs.existsSync(path.join(restored, "hermes-shared/.papierkorb"))).toBe(false);
    const config = fs.readdirSync(dir).find(name => name.startsWith("hermes-config-"));
    expect(config).toBeTruthy();
    restore(config!);
    expect(fs.readFileSync(path.join(restored, "SOUL.md"), "utf8")).toBe("Testprofil");
    expect(fs.readFileSync(path.join(restored, "config.yaml"), "utf8")).toBe('model: demo\napi_key: "<redacted>"\n');

    for (let i = 1; i <= KEEP_ARCHIVES + 2; i++) {
      last = await runBackup({ dir, dataDir: data, sharedDir: shared, hermesHome: home, now: base + i * 86_400_000 });
    }
    const status = getBackupStatus(dir);
    expect(status.count).toBe(KEEP_ARCHIVES);
    expect(status.ok).toBe(true);
    expect(status.file).toBe(last.file);
    // About 22 real tar processes: GNU tar from Git for Windows takes ~0.1 s each, more under parallel test load.
  }, 30_000);

  it("reports a broken or truncated archive as unreadable", async () => {
    const dir = tmp("hp-bk3-");
    fs.writeFileSync(path.join(dir, "kaputt.tgz"), Buffer.from("not a gzip archive at all"));
    await expect(verifyArchive(dir, "kaputt.tgz")).rejects.toThrow(/nicht lesbar/);
  });

  it("reports a failure instead of throwing when there is nothing to back up", async () => {
    const dir = tmp("hp-bk2-");
    const res = await runBackup({ dir, dataDir: "/nonexistent-a", sharedDir: "/nonexistent-b", now: 1 });
    expect(res.ok).toBe(false);
    expect(getBackupStatus(dir).ok).toBe(false);
  });
});
