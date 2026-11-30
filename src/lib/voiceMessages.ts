/**
 * Voice messages: a recording is transcribed on the server and sent as text with a microphone marker, so the bot
 * knows it was spoken. Per bot (stored on this device), the reply to a voice message is read aloud automatically,
 * and optionally every reply.
 */

export const VOICE_MARK = "🎤";

export interface VoiceReplySettings {
  /** Read the reply aloud when my message was a voice message. */
  afterVoice: boolean;
  /** Read every reply aloud. */
  always: boolean;
}

const DEFAULTS: VoiceReplySettings = { afterVoice: true, always: false };
const storageKey = (bot: string) => `hp.voiceReplies.${bot}`;
const listeners = new Set<() => void>();

export function voiceMessageText(transcript: string): string {
  return `${VOICE_MARK} ${transcript.trim()}`;
}

export function isVoiceMessage(content: string | null | undefined): boolean {
  return (content || "").trimStart().startsWith(VOICE_MARK);
}

export function shouldSpeakReply(settings: VoiceReplySettings, lastWasVoice: boolean): boolean {
  return settings.always || (settings.afterVoice && lastWasVoice);
}

export function getVoiceReplySettings(bot: string): VoiceReplySettings {
  try {
    const raw = localStorage.getItem(storageKey(bot));
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<VoiceReplySettings>;
    return {
      afterVoice: typeof parsed.afterVoice === "boolean" ? parsed.afterVoice : DEFAULTS.afterVoice,
      always: typeof parsed.always === "boolean" ? parsed.always : DEFAULTS.always,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function setVoiceReplySettings(bot: string, next: VoiceReplySettings): void {
  try {
    localStorage.setItem(storageKey(bot), JSON.stringify(next));
  } catch {
    // private mode: keep defaults
  }
  for (const fn of listeners) fn();
}

export function subscribeVoiceReplySettings(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
