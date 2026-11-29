import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cleanRelativePath, listFolder, moveToTrash, resolveInside, searchShared } from "./sharedFiles.js";

function tmpRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "hp-shared-"));
}

describe("shared folder", () => {
  it("accepts normal paths and refuses unsafe ones", () => {
    expect(cleanRelativePath("Belege/2026/rechnung.pdf")).toBe("Belege/2026/rechnung.pdf");
    expect(cleanRelativePath("")).toBe("");
    for (const bad of ["../x", "a/../../x", ".geheim", "a/.papierkorb/x", "a\\b", "a\0b", "a/b:c", "1/2/3/4/5/6/7"]) {
      expect(cleanRelativePath(bad)).toBeNull();
    }
  });
  it("keeps resolved paths inside the root, also against symlinks", () => {
    const root = tmpRoot();
    const outside = tmpRoot();
    fs.writeFileSync(path.join(outside, "geheim.txt"), "x");
    try {
      fs.symlinkSync(outside, path.join(root, "link"));
    } catch {
      return; // symlinks not permitted here (Windows without privilege)
    }
    expect(resolveInside(root, "link/geheim.txt")).toBeNull();
    expect(resolveInside(root, "ok/neu.txt")).toBe(path.join(root, "ok", "neu.txt"));
  });
  it("lists folders first, hides dot entries and moves deleted files to the trash", () => {
    const root = tmpRoot();
    fs.mkdirSync(path.join(root, "Belege"));
    fs.writeFileSync(path.join(root, "b.txt"), "bb");
    fs.writeFileSync(path.join(root, "a.txt"), "a");
    fs.writeFileSync(path.join(root, ".versteckt"), "x");
    const list = listFolder(root, "")!;
    expect(list.map((e) => e.name)).toEqual(["Belege", "a.txt", "b.txt"]);
    expect(list[2].size).toBe(2);
    expect(moveToTrash(root, "a.txt")).toMatch(/__a\.txt$/);
    expect(fs.existsSync(path.join(root, "a.txt"))).toBe(false);
    expect(listFolder(root, "")!.map((e) => e.name)).toEqual(["Belege", "b.txt"]);
    expect(moveToTrash(root, "gibt-es-nicht.txt")).toBeNull();
  });
});

describe("shared folder HTTP route", () => {
  it("uploads, lists, downloads as attachment and trashes; refuses traversal and unauthenticated calls", async () => {
    const http = await import("node:http");
    const root = tmpRoot();
    process.env.HERMES_POCKET_SHARED_DIR = root;
    const { vi } = await import("vitest");
    let authed = true;
    vi.resetModules();
    vi.doMock("./push.js", () => ({ verifyHermesSession: async () => authed }));
    const { handlePocketFilesRoute } = await import("./sharedFiles.js");
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || "/", "http://localhost");
      void handlePocketFilesRoute(req, res, {} as never, url);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/pocket/files`;
    const same = { Origin: base.replace("/api/pocket/files", ""), Host: new URL(base).host };
    try {
      const put = await fetch(`${base}?path=Belege/a.html`, { method: "PUT", body: "<script>1</script>", headers: same });
      expect(put.status).toBe(200);
      expect(fs.readFileSync(path.join(root, "Belege", "a.html"), "utf8")).toBe("<script>1</script>");
      const list = (await (await fetch(`${base}?path=Belege`)).json()) as { entries: { name: string }[] };
      expect(list.entries.map((e) => e.name)).toEqual(["a.html"]);
      const dl = await fetch(`${base}?path=Belege/a.html`);
      expect(dl.headers.get("content-disposition")).toMatch(/^attachment/);
      expect(dl.headers.get("x-content-type-options")).toBe("nosniff");
      expect((await fetch(`${base}?path=../etc/passwd`)).status).toBe(400);
      const del = await fetch(base, { method: "POST", body: JSON.stringify({ action: "delete", path: "Belege/a.html" }), headers: same });
      expect(del.status).toBe(200);
      expect(fs.existsSync(path.join(root, "Belege", "a.html"))).toBe(false);
      authed = false;
      expect((await fetch(`${base}?path=`)).status).toBe(401);
    } finally {
      server.close();
      vi.doUnmock("./push.js");
      delete process.env.HERMES_POCKET_SHARED_DIR;
    }
  });
});

describe("shared folder search", () => {
  it("finds names and text, recursively, never the trash, and ignores too short terms", () => {
    const root = tmpRoot();
    fs.mkdirSync(path.join(root, "Recherche"), { recursive: true });
    fs.mkdirSync(path.join(root, ".papierkorb"), { recursive: true });
    fs.writeFileSync(path.join(root, "Recherche", "Kopfhoerer-Vergleich.md"), "Sony ist am besten bei Akkulaufzeit");
    fs.writeFileSync(path.join(root, "notiz.txt"), "Termin beim Zahnarzt am Montag");
    fs.writeFileSync(path.join(root, ".papierkorb", "alt.md"), "Zahnarzt alt");
    const byName = searchShared(root, "kopfh");
    expect(byName.map((h) => [h.path, h.match])).toEqual([["Recherche/Kopfhoerer-Vergleich.md", "name"]]);
    const byText = searchShared(root, "zahnarzt");
    expect(byText).toHaveLength(1);
    expect(byText[0]).toMatchObject({ path: "notiz.txt", match: "text" });
    expect(byText[0].snippet).toContain("Zahnarzt");
    expect(searchShared(root, "a")).toEqual([]);
  });
});
