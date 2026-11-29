import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { KEEP_ARCHIVES, getBackupStatus, runBackup } from "./appBackup.js";

function tmp(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// Archive creation relies on a Unix tar; on Windows the paths confuse GNU tar. Verified on the Linux server.
describe.skipIf(process.platform === "win32")("app backup", () => {
  it("archives app data and the shared folder without its trash, keeps 7, and reports the state", async () => {
    const dir = tmp("hp-bk-");
    const data = path.join(tmp("hp-data-"), ".data");
    const shared = path.join(tmp("hp-shared-"), "hermes-shared");
    fs.mkdirSync(data);
    fs.mkdirSync(path.join(shared, "Belege"), { recursive: true });
    fs.mkdirSync(path.join(shared, ".papierkorb"), { recursive: true });
    fs.writeFileSync(path.join(data, "ui-preferences.json"), "{}");
    fs.writeFileSync(path.join(shared, "Belege", "a.md"), "# beleg");
    fs.writeFileSync(path.join(shared, ".papierkorb", "weg.md"), "# weg");

    const base = Date.UTC(2026, 10, 1, 3, 0, 0);
    let last = await runBackup({ dir, dataDir: data, sharedDir: shared, now: base });
    expect(last.ok).toBe(true);
    const list = execFileSync("tar", [...(process.platform === "win32" ? ["--force-local"] : []), "tzf", path.join(dir, last.file as string)]).toString();
    expect(list).toContain(".data/ui-preferences.json");
    expect(list).toContain("hermes-shared/Belege/a.md");
    expect(list).not.toContain("weg.md");

    for (let i = 1; i <= KEEP_ARCHIVES + 2; i++) {
      last = await runBackup({ dir, dataDir: data, sharedDir: shared, now: base + i * 86_400_000 });
    }
    const status = getBackupStatus(dir);
    expect(status.count).toBe(KEEP_ARCHIVES);
    expect(status.ok).toBe(true);
    expect(status.file).toBe(last.file);
  });

  it("reports a failure instead of throwing when there is nothing to back up", async () => {
    const dir = tmp("hp-bk2-");
    const res = await runBackup({ dir, dataDir: "/nonexistent-a", sharedDir: "/nonexistent-b", now: 1 });
    expect(res.ok).toBe(false);
    expect(getBackupStatus(dir).ok).toBe(false);
  });
});
