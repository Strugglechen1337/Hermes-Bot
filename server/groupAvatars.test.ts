import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  MAX_GROUP_AVATAR_BYTES,
  deleteGroupAvatar,
  groupAvatarFile,
  groupAvatarVersions,
  saveGroupAvatar,
} from "./groupAvatars.js";

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);

describe("group avatars", () => {
  it("never lets a room id reach the path", () => {
    expect(groupAvatarFile("../../etc/passwd", "/x")).toBeNull();
    expect(groupAvatarFile("room-1", "/x")).toMatch(/[\\/][0-9a-f]{40}\.jpg$/);
  });

  it("saves JPEGs only, lists versions and deletes", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-ga-"));
    expect(saveGroupAvatar("room-1", Buffer.from("not an image"), dir)).toBe(false);
    expect(saveGroupAvatar("room-1", Buffer.alloc(MAX_GROUP_AVATAR_BYTES + 10, 0xff), dir)).toBe(false);
    expect(saveGroupAvatar("room-1", jpeg, dir)).toBe(true);
    const versions = groupAvatarVersions(["room-1", "room-2"], dir);
    expect(Object.keys(versions)).toEqual(["room-1"]);
    expect(versions["room-1"]).toBeGreaterThan(0);
    deleteGroupAvatar("room-1", dir);
    expect(groupAvatarVersions(["room-1"], dir)).toEqual({});
  });
});
