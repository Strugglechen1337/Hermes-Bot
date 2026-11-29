import { beforeEach, describe, expect, it, vi } from "vitest";

const started: number[] = [];
class FakeCtx {
  state = "running";
  currentTime = 0;
  destination = {};
  createOscillator() {
    return {
      type: "",
      frequency: { value: 0 },
      connect: (n: unknown) => n,
      start: () => started.push(1),
      stop: () => undefined,
    };
  }
  createGain() {
    return {
      gain: { setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined },
      connect: (n: unknown) => n,
    };
  }
  resume() {
    return Promise.resolve();
  }
}

describe("sounds", () => {
  beforeEach(() => {
    started.length = 0;
    vi.resetModules();
    localStorage.clear();
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeCtx;
  });

  it("defaults to soft and persists the choice", async () => {
    const { loadSoundPrefs, saveSoundPrefs } = await import("./sounds");
    expect(loadSoundPrefs()).toEqual({ enabled: true, volume: "soft" });
    saveSoundPrefs({ enabled: false, volume: "normal" });
    expect(loadSoundPrefs()).toEqual({ enabled: false, volume: "normal" });
  });

  it("plays two notes for a reply, at most once per 1.5 s, never when switched off", async () => {
    const { playReceiveSound, saveSoundPrefs } = await import("./sounds");
    playReceiveSound();
    expect(started.length).toBe(2);
    playReceiveSound();
    expect(started.length).toBe(2);
    saveSoundPrefs({ enabled: false, volume: "soft" });
    playReceiveSound(false);
    expect(started.length).toBe(2);
  });
});
