import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class FakeRecognition {
  static all: FakeRecognition[] = [];
  onstart: (() => void) | null = null;
  onresult = null;
  onerror = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
  constructor() {
    FakeRecognition.all.push(this);
  }
}
const callbacks = () => ({ baseText: "", onTranscript: vi.fn(), onStateChange: vi.fn() });

describe("dictation on iOS", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    FakeRecognition.all = [];
    vi.stubGlobal("webkitSpeechRecognition", FakeRecognition);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("does not start again when it is stopped during the short pause between two sessions", async () => {
    const { speechDictation } = await import("./speechDictation");
    speechDictation.start(callbacks());
    speechDictation.start(callbacks()); // queued until the first one has ended
    FakeRecognition.all[0].onend?.();
    speechDictation.stop();
    vi.advanceTimersByTime(500);
    expect(FakeRecognition.all[0].start).toHaveBeenCalledTimes(1);
    expect(speechDictation.isActive()).toBe(false);
  });

  it("ignores the late end of a recogniser that was replaced", async () => {
    const { speechDictation } = await import("./speechDictation");
    speechDictation.start(callbacks());
    const lateEnd = FakeRecognition.all[0].onend;
    vi.advanceTimersByTime(3600); // iOS never answered: discarded
    speechDictation.start(callbacks());
    expect(FakeRecognition.all).toHaveLength(2);
    lateEnd?.();
    expect(speechDictation.isActive()).toBe(true);
  });
});
