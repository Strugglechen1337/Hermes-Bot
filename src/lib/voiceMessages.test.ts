import { describe, expect, it } from "vitest";
import { isVoiceMessage, shouldSpeakReply, voiceMessageText } from "./voiceMessages";

describe("voice messages", () => {
  it("marks spoken messages and recognises them again", () => {
    expect(voiceMessageText("  Wie wird das Wetter? ")).toBe("🎤 Wie wird das Wetter?");
    expect(isVoiceMessage("🎤 Hallo")).toBe(true);
    expect(isVoiceMessage("Hallo 🎤")).toBe(false);
    expect(isVoiceMessage(undefined)).toBe(false);
  });

  it("speaks the reply after a voice message, or always when chosen", () => {
    expect(shouldSpeakReply({ afterVoice: true, always: false }, true)).toBe(true);
    expect(shouldSpeakReply({ afterVoice: true, always: false }, false)).toBe(false);
    expect(shouldSpeakReply({ afterVoice: false, always: false }, true)).toBe(false);
    expect(shouldSpeakReply({ afterVoice: false, always: true }, false)).toBe(true);
  });
});
