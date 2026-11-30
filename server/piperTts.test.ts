import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  LOCAL_CHOICE,
  OPENAI_VOICES,
  VOICES,
  assignVoices,
  availableVoices,
  chooseVoice,
  cleanSpeechText,
  currentAssignments,
  currentChatGptAssignments,
  effectiveAssignments,
  getOpenAiKey,
  isValidOpenAiKeyFormat,
  listBots,
  loadAssignments,
  loadChatGptAssignments,
  saveOpenAiKey,
  selectableVoices,
} from "./piperTts.js";

function fakePiper(models: string[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-piper-"));
  fs.mkdirSync(path.join(dir, "piper"), { recursive: true });
  fs.writeFileSync(path.join(dir, "piper", "piper"), "");
  fs.mkdirSync(path.join(dir, "voices"));
  for (const m of models) {
    fs.writeFileSync(path.join(dir, "voices", `${m}.onnx`), "");
    fs.writeFileSync(path.join(dir, "voices", `${m}.onnx.json`), "{}");
  }
  return dir;
}

describe("piper voices", () => {
  it("offers only voices whose model is installed, and none without the binary", () => {
    const dir = fakePiper(["de_DE-kerstin-medium"]);
    expect(availableVoices(dir).map((v) => v.id)).toEqual(["kerstin", "kerstin-hell", "kerstin-warm"]);
    fs.rmSync(path.join(dir, "piper", "piper"));
    expect(availableVoices(dir)).toEqual([]);
  });

  it("gives each bot a different voice, keeps choices and forgets deleted bots", () => {
    const voices = VOICES.slice(0, 3);
    const a = assignVoices(["default", "mia", "emma"], {}, voices);
    expect(new Set(Object.values(a)).size).toBe(3);
    expect(a.default).toBe("kerstin");
    const b = assignVoices(["default", "mia", "emma", "zoe"], { ...a, gone: "eva" }, voices);
    expect(b.gone).toBeUndefined();
    expect({ default: b.default, mia: b.mia, emma: b.emma }).toEqual(a);
    expect(b.zoe).toBeTruthy();
    expect(assignVoices(["x"], {}, [])).toEqual({});
  });

  it("stores the automatic choice so it stays stable when bots are added", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "hp-home-"));
    fs.mkdirSync(path.join(home, "profiles", "mia"), { recursive: true });
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-data-"));
    const dir = fakePiper(["de_DE-kerstin-medium", "de_DE-ramona-low", "de_DE-eva_k-x_low"]);
    expect(listBots(home)).toEqual(["default", "mia"]);
    const first = currentAssignments({ home, dataDir, dir });
    expect(loadAssignments(dataDir)).toEqual(first);
    fs.mkdirSync(path.join(home, "profiles", "anna"));
    const second = currentAssignments({ home, dataDir, dir });
    expect(second.mia).toBe(first.mia);
    expect(second.anna).not.toBe(first.mia);
  });

  it("offers the ChatGPT voices only with a stored key and never hands them out automatically", () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-data-"));
    const dir = fakePiper(["de_DE-kerstin-medium"]);
    expect(selectableVoices({ dir, dataDir }).map((v) => v.id)).toEqual(["kerstin", "kerstin-hell", "kerstin-warm"]);
    expect(isValidOpenAiKeyFormat("hallo")).toBe(false);
    expect(isValidOpenAiKeyFormat(`sk-proj-${"a".repeat(40)}`)).toBe(true);
    saveOpenAiKey(`sk-${"b".repeat(30)}`, dataDir);
    expect(getOpenAiKey(dataDir)).toBe(`sk-${"b".repeat(30)}`);
    const ids = selectableVoices({ dir, dataDir }).map((v) => v.id);
    expect(ids[0]).toBe("openai-marin");
    expect(ids).toContain("kerstin");
    saveOpenAiKey(null, dataDir);
    expect(getOpenAiKey(dataDir)).toBeNull();
  });

  it("gives every bot its own ChatGPT voice with a key and keeps its local voice as fallback", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "hp-home-"));
    fs.mkdirSync(path.join(home, "profiles", "mia"), { recursive: true });
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-data-"));
    const dir = fakePiper(["de_DE-kerstin-medium", "de_DE-ramona-low"]);
    const opts = { home, dataDir, dir };

    const before = effectiveAssignments(opts);
    expect(before.voices).toEqual(before.fallback);
    expect(currentChatGptAssignments(opts)).toEqual({});

    saveOpenAiKey(`sk-${"c".repeat(30)}`, dataDir);
    const after = effectiveAssignments(opts);
    expect(after.fallback).toEqual(before.fallback);
    expect(after.voices.default.startsWith("openai-")).toBe(true);
    expect(after.voices.mia.startsWith("openai-")).toBe(true);
    expect(after.voices.mia).not.toBe(after.voices.default);

    chooseVoice("mia", "ramona", opts);
    expect(effectiveAssignments(opts).voices.mia).toBe("ramona");
    expect(loadChatGptAssignments(dataDir).mia).toBe(LOCAL_CHOICE);
    chooseVoice("mia", OPENAI_VOICES[1].id, opts);
    expect(effectiveAssignments(opts).voices.mia).toBe(OPENAI_VOICES[1].id);
    expect(effectiveAssignments(opts).fallback.mia).toBe("ramona");

    saveOpenAiKey(null, dataDir);
    expect(effectiveAssignments(opts).voices.mia).toBe("ramona");
  });

  it("cleans and caps the text", () => {
    expect(cleanSpeechText("  Hallo\n\n Welt\u0007 ")).toBe("Hallo Welt");
    expect(cleanSpeechText("a".repeat(5000))).toHaveLength(1500);
  });
});
