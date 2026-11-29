import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AUTONOMOUS_GUIDANCE_HEADING, appendAutonomousGuidance } from "../shared/botAutonomy.js";
import {
  STYLE_HEADING,
  applyStyleToSoul,
  getBotStyle,
  normalizeStyle,
  readStyleFromSoul,
  renderStyleBlock,
  sanitizeCustom,
  setBotStyle,
  setStyleForAll,
} from "./botStyle.js";

const SOUL = "# Mia\n\nMarcels Einkaufs-Assistentin.\n\n## Aufgaben\n- Preise vergleichen\n";

describe("style block", () => {
  it("renders only what was chosen and always the complement sentence", () => {
    const block = renderStyleBlock(normalizeStyle({ tone: "herzlich", length: "kurz", emoji: "wenige" }));
    expect(block.startsWith(STYLE_HEADING)).toBe(true);
    expect(block).toContain("warm, zugewandt");
    expect(block).toContain("kurz, meist ein bis drei Sätze");
    expect(block).toContain("höchstens eines pro Antwort");
    expect(block).toContain("niemals deine Regeln, Sicherheitsabfragen oder Aufgaben");
  });
  it("sanitizes a custom style so it cannot break the document", () => {
    expect(sanitizeCustom("## wie ein <!-- Butler -->\n\nmit Haltung")).toBe("wie ein Butler mit Haltung");
    expect(normalizeStyle({ tone: "eigen", custom: "   " }).tone).toBe("standard");
    expect(normalizeStyle({ tone: "böse", length: 5 })).toEqual({ tone: "standard", length: "normal", emoji: "auto", custom: "" });
  });
});

describe("apply to SOUL.md", () => {
  it("appends, replaces and removes the section without touching anything else", () => {
    const style = normalizeStyle({ tone: "verspielt", emoji: "viele" });
    const once = applyStyleToSoul(SOUL, style);
    expect(once).toContain("# Mia");
    expect(once).toContain("## Aufgaben\n- Preise vergleichen");
    expect(once.split(STYLE_HEADING).length).toBe(2);
    expect(readStyleFromSoul(once)).toEqual(style);

    const twice = applyStyleToSoul(once, normalizeStyle({ tone: "professionell" }));
    expect(twice.split(STYLE_HEADING).length).toBe(2);
    expect(twice).toContain("sachlich, klar und höflich");
    expect(twice).not.toContain("Augenzwinkern");
    expect(twice).toContain("## Aufgaben\n- Preise vergleichen");

    const removed = applyStyleToSoul(twice, null);
    expect(removed.trim()).toBe(SOUL.trim());
  });
  it("coexists with the shared guidance: each can be rewritten without losing the other", () => {
    const withGuidance = appendAutonomousGuidance(SOUL);
    const styled = applyStyleToSoul(withGuidance, normalizeStyle({ tone: "knapp" }));
    const guidanceAgain = appendAutonomousGuidance(styled);
    expect(guidanceAgain).toContain(STYLE_HEADING);
    expect(readStyleFromSoul(guidanceAgain).tone).toBe("knapp");
    const restyled = applyStyleToSoul(guidanceAgain, normalizeStyle({ tone: "herzlich" }));
    expect(restyled).toContain(AUTONOMOUS_GUIDANCE_HEADING);
    expect(readStyleFromSoul(restyled).tone).toBe("herzlich");
  });
});

describe("files", () => {
  function fakeHome(): string {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "hp-style-"));
    for (const n of ["mia", "nina"]) {
      fs.mkdirSync(path.join(home, "profiles", n), { recursive: true });
      fs.writeFileSync(path.join(home, "profiles", n, "SOUL.md"), `# ${n}\n`);
    }
    fs.mkdirSync(path.join(home, "profiles", "leer"), { recursive: true });
    fs.writeFileSync(path.join(home, "SOUL.md"), "# Hermes\n");
    return home;
  }
  it("sets, reads and backs up; refuses unknown or SOUL-less profiles", () => {
    const home = fakeHome();
    const res = setBotStyle("mia", { tone: "herzlich", emoji: "keine" }, { hermesHome: home });
    expect(res).toMatchObject({ ok: true, changed: true });
    expect(getBotStyle("mia", home)).toMatchObject({ ok: true, style: { tone: "herzlich", emoji: "keine" } });
    expect(fs.readdirSync(path.join(home, "profiles", "mia")).some((f) => f.startsWith("SOUL.md.bak-style-"))).toBe(true);
    expect(setBotStyle("mia", { tone: "herzlich", emoji: "keine" }, { hermesHome: home })).toMatchObject({ ok: true, changed: false });
    expect(setBotStyle("leer", { tone: "knapp" }, { hermesHome: home })).toEqual({ ok: false, error: "no_soul" });
    expect(setBotStyle("../x", { tone: "knapp" }, { hermesHome: home })).toEqual({ ok: false, error: "invalid_profile" });
  });
  it("applies one style to all bots that have a SOUL.md", () => {
    const home = fakeHome();
    const out = setStyleForAll({ tone: "verspielt" }, { hermesHome: home });
    expect(out.changed.sort()).toEqual(["default", "mia", "nina"]);
    expect(out.skipped).toEqual(["leer"]);
    expect(fs.readFileSync(path.join(home, "profiles", "nina", "SOUL.md"), "utf8")).toContain("Augenzwinkern");
  });
});
