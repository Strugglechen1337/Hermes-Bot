import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyBrowserKind, setCdpUrl, syncAutoBrowser, readBrowserKind } from "./browserConfig.js";

const URL9223 = "http://127.0.0.1:9223";

describe("setCdpUrl", () => {
  it("adds a browser block, replaces a URL, adds into an existing block and removes", () => {
    expect(setCdpUrl("model: x\n", URL9223)).toBe(`model: x\n\nbrowser:\n  cdp_url: ${URL9223}\n`);
    expect(setCdpUrl("model: x\nbrowser:\n  cdp_url: http://127.0.0.1:9999\n  other: 1\nagent:\n  y: 2\n", URL9223)).toBe(
      `model: x\nbrowser:\n  cdp_url: ${URL9223}\n  other: 1\nagent:\n  y: 2\n`
    );
    expect(setCdpUrl("browser:\n  headless: true\nagent:\n  y: 2\n", URL9223)).toBe(
      `browser:\n  headless: true\n  cdp_url: ${URL9223}\nagent:\n  y: 2\n`
    );
    expect(setCdpUrl("browser:\n    headless: true\n", URL9223)).toBe(`browser:\n    headless: true\n    cdp_url: ${URL9223}\n`);
    expect(setCdpUrl(`browser:\n  cdp_url: ${URL9223}\n  keep: 1\n`, null)).toBe("browser:\n  keep: 1\n");
    expect(setCdpUrl("model: x\n", null)).toBe("model: x\n");
  });
  it("is stable when nothing changes", () => {
    const text = `browser:\n  cdp_url: ${URL9223}\n`;
    expect(setCdpUrl(text, URL9223)).toBe(text);
  });
});

function fakeHome(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hp-browser-"));
  for (const [name, cfg] of Object.entries({
    mia: "model: x\n",
    nina: "browser:\n  cdp_url: http://127.0.0.1:9224\n",
    geheim: "model: y\n",
    eigen: "browser:\n  cdp_url: http://127.0.0.1:9555\n",
  })) {
    fs.mkdirSync(path.join(home, "profiles", name), { recursive: true });
    fs.writeFileSync(path.join(home, "profiles", name, "config.yaml"), cfg);
  }
  fs.writeFileSync(path.join(home, "config.yaml"), "model: z\n");
  return home;
}

describe("assigning browsers", () => {
  it("assigns, reports the kind, writes a backup and refuses private bots", () => {
    const home = fakeHome();
    const isPrivate = (n: string) => n === "geheim";
    expect(applyBrowserKind("mia", "shopping", { hermesHome: home, isPrivate })).toEqual({ ok: true, changed: true, kind: "shopping" });
    expect(readBrowserKind("mia", home)).toBe("shopping");
    expect(fs.readdirSync(path.join(home, "profiles", "mia")).some((f) => f.startsWith("config.yaml.bak-"))).toBe(true);
    expect(applyBrowserKind("mia", "shopping", { hermesHome: home, isPrivate })).toEqual({ ok: true, changed: false, kind: "shopping" });
    expect(applyBrowserKind("mia", "none", { hermesHome: home, isPrivate })).toMatchObject({ ok: true, kind: "none" });
    expect(readBrowserKind("mia", home)).toBe("none");
    expect(applyBrowserKind("geheim", "research", { hermesHome: home, isPrivate })).toEqual({ ok: false, error: "private_bot" });
    expect(applyBrowserKind("../x", "research", { hermesHome: home, isPrivate })).toEqual({ ok: false, error: "invalid_profile" });
    expect(applyBrowserKind("gibtsnicht", "research", { hermesHome: home, isPrivate })).toEqual({ ok: false, error: "not_found" });
  });
  it("auto sync gives only bots without any browser the research browser, never private or custom ones", () => {
    const home = fakeHome();
    const changed = syncAutoBrowser({ hermesHome: home, isPrivate: (n) => n === "geheim" }).sort();
    expect(changed).toEqual(["default", "mia"]);
    expect(readBrowserKind("mia", home)).toBe("research");
    expect(readBrowserKind("geheim", home)).toBe("none");
    expect(fs.readFileSync(path.join(home, "profiles", "eigen", "config.yaml"), "utf8")).toContain("9555");
    expect(syncAutoBrowser({ hermesHome: home, isPrivate: (n) => n === "geheim" })).toEqual([]);
  });
});
