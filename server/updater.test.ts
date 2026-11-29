import { describe, expect, it } from "vitest";
import { compareSemver, pickLatestTag } from "./updater.js";
import { APP_VERSION } from "./version.js";

describe("compareSemver", () => {
  it("compares semantic versions with or without leading v", () => {
    expect(compareSemver("2.0.0", "1.9.9")).toBe(1);
    expect(compareSemver("v2.1.0", "2.0.9")).toBe(1);
    expect(compareSemver("2.0.0", "v2.0.0")).toBe(0);
    expect(compareSemver("1.0.0", "2.0.0")).toBe(-1);
  });
});

describe("update check", () => {
  it("picks the highest version tag and ignores other tags", () => {
    expect(pickLatestTag([{ name: "v2.4.0" }, { name: "v3.10.1" }, { name: "v3.9.0" }, { name: "backup-old" }])).toBe("3.10.1");
    expect(pickLatestTag([{ name: "nightly" }])).toBeNull();
    expect(pickLatestTag([])).toBeNull();
  });
  it("knows its own version from the build, not from a package.json next to the server", () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
