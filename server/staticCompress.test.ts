import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { compressedFile, isCompressible, pickEncoding } from "./staticCompress.js";

describe("static compression", () => {
  it("prefers brotli, falls back to gzip, honours q=0 and a missing header", () => {
    expect(pickEncoding("gzip, deflate, br")).toBe("br");
    expect(pickEncoding("gzip")).toBe("gzip");
    expect(pickEncoding("br;q=0, gzip")).toBe("gzip");
    expect(pickEncoding("identity")).toBeNull();
    expect(pickEncoding(undefined)).toBeNull();
  });

  it("only compresses text assets that are big enough", () => {
    expect(isCompressible(".js", 5000)).toBe(true);
    expect(isCompressible(".png", 5000)).toBe(false);
    expect(isCompressible(".js", 100)).toBe(false);
  });

  it("round-trips a file and recompresses after it changed", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-cmp-"));
    const file = path.join(dir, "a.js");
    fs.writeFileSync(file, "const a = 1;\n".repeat(500));
    const br = compressedFile(file, "br")!;
    expect(zlib.brotliDecompressSync(br).toString()).toBe("const a = 1;\n".repeat(500));
    expect(compressedFile(file, "br")).toBe(br);
    expect(zlib.gunzipSync(compressedFile(file, "gzip")!).length).toBe(6500);
    fs.writeFileSync(file, "const b = 2;\n".repeat(600));
    const again = compressedFile(file, "br")!;
    expect(zlib.brotliDecompressSync(again).toString()).toBe("const b = 2;\n".repeat(600));
    expect(compressedFile(path.join(dir, "missing.js"), "br")).toBeNull();
  });
});
