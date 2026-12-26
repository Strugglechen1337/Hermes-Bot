import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadServerUiPreferences, saveServerUiPreferences } from "./preferences.js";

const origDataDir = process.env.PUSH_DATA_DIR;
const tempDirs: string[] = [];

afterEach(() => {
  if (origDataDir === undefined) {
    delete process.env.PUSH_DATA_DIR;
  } else {
    process.env.PUSH_DATA_DIR = origDataDir;
  }
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("server UI preferences", () => {
  it("persists hiddenProfiles and hashed vaultPinHash cleanly while filtering invalid entries", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-prefs-test-"));
    tempDirs.push(dir);
    process.env.PUSH_DATA_DIR = dir;

    expect(loadServerUiPreferences()).toMatchObject({
      hiddenProfiles: [],
      vaultPinHash: null,
    });

    const validHash = "a".repeat(64);
    const saved = saveServerUiPreferences({
      hiddenProfiles: ["default", "mika", "bad name!", "mika"],
      vaultPinHash: validHash,
    });
    expect(saved.hiddenProfiles).toEqual(["mika"]);
    expect(saved.vaultPinHash).toBe(validHash);

    const reloaded = loadServerUiPreferences();
    expect(reloaded.hiddenProfiles).toEqual(["mika"]);
    expect(reloaded.vaultPinHash).toBe(validHash);

    const cleared = saveServerUiPreferences({ vaultPinHash: null });
    expect(cleared.vaultPinHash).toBeNull();
    expect(cleared.hiddenProfiles).toEqual(["mika"]);
  });
});

it("gives every save its own version, even within the same millisecond", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-prefs-version-"));
  tempDirs.push(dir);
  process.env.PUSH_DATA_DIR = dir;
  const versions = Array.from({ length: 20 }, () => saveServerUiPreferences({ hidePushPreview: true }).updatedAt);
  expect(new Set(versions).size).toBe(20);
  expect(loadServerUiPreferences().updatedAt).toBe(versions[19]);
});

describe("approval rules in server preferences", () => {
  it("keeps valid rules and drops broken ones", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-prefs-rules-"));
    tempDirs.push(dir);
    process.env.PUSH_DATA_DIR = dir;
    const saved = saveServerUiPreferences({
      approvalRules: [
        { id: "a", match: " docker ps ", action: "allow" },
        { id: "b", match: "kubectl", action: "ask", profile: "mia" },
        { id: "c", match: "", action: "allow" },
        { id: "d", match: "x", action: "nope" as never },
      ],
    });
    expect(saved.approvalRules).toEqual([
      { id: "a", match: "docker ps", action: "allow" },
      { id: "b", match: "kubectl", action: "ask", profile: "mia" },
    ]);
    expect(loadServerUiPreferences().approvalRules).toHaveLength(2);
  });
});
