import { beforeEach, describe, expect, it, vi } from "vitest";

const started: number[] = [];
let fakeState = "running";
class FakeCtx {
  get state() {
    return fakeState;
  }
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
    fakeState = "running";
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
    await playReceiveSound();
    expect(started.length).toBe(2);
    await playReceiveSound();
    expect(started.length).toBe(2);
    saveSoundPrefs({ enabled: false, volume: "soft" });
    await playReceiveSound(false);
    expect(started.length).toBe(2);
  });

  it("the Anhören button always plays, even when sounds are off", async () => {
    const { playReceiveSound, saveSoundPrefs } = await import("./sounds");
    saveSoundPrefs({ enabled: false, volume: "normal" });
    await playReceiveSound(true);
    expect(started.length).toBe(2);
  });

  it("falls back to an audio element when the audio engine stays asleep", async () => {
    fakeState = "suspended";
    const played = vi.fn().mockResolvedValue(undefined);
    (globalThis as unknown as { Audio: unknown }).Audio = class {
      volume = 0;
      play = played;
    };
    URL.createObjectURL = vi.fn(() => "blob:test");
    URL.revokeObjectURL = vi.fn();
    const { playReceiveSound } = await import("./sounds");
    await playReceiveSound(true);
    expect(started.length).toBe(0);
    expect(played).toHaveBeenCalledTimes(1);
  });

  it("renders a valid WAV with audible samples", async () => {
    const { renderWav } = await import("./sounds");
    const wav = renderWav([{ freq: 660, start: 0, length: 0.2 }], 0.16);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe("WAVE");
    const view = new DataView(wav.buffer);
    let max = 0;
    for (let i = 44; i + 1 < wav.length; i += 2) max = Math.max(max, Math.abs(view.getInt16(i, true)));
    expect(max).toBeGreaterThan(2000);
  });

  it("does not eagerly create AudioContext on installSoundUnlock or taps (CarPlay safe)", async () => {
    const ctorSpy = vi.fn();
    (window as unknown as { AudioContext: unknown }).AudioContext = ctorSpy;
    const { installSoundUnlock } = await import("./sounds");
    installSoundUnlock();
    window.dispatchEvent(new Event("click"));
    window.dispatchEvent(new Event("touchend"));
    expect(ctorSpy).not.toHaveBeenCalled();
  });
});
