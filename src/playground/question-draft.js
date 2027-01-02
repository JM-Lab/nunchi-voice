import { decodeClip } from '../audio/clip.js';
import { systemClock } from '../lib/clock.js';
import { createVoiceInput } from './voice-input.js';

export function createQuestionDraft({ openMicrophone, audioContext, language, onChange, clock = systemClock }) {
  const draft = { text: '', clip: null };
  const voice = createVoiceInput({ openMicrophone, language, keepsSound: true, read: withBuffer, onHeard: takeRecording, onChange, clock });

  async function withBuffer(recorded) {
    return { ...recorded, buffer: await decodeClip(audioContext(), recorded.bytes) };
  }

  function takeRecording({ text, failure, buffer, bytes, mimeType }) {
    if (failure || (text && !buffer)) {
      if (text) Object.assign(draft, { text, clip: null });
      return { problemKey: 'dictation.unusable', isBroken: true };
    }
    if (!buffer) return { problemKey: 'dictation.noSpeech' };
    const writtenText = draft.clip ? '' : draft.text;
    draft.text = text || writtenText;
    draft.clip = { bytes, mimeType, durationMs: Math.round(buffer.duration * 1000) };
    return { problemKey: draft.text ? '' : 'compare.noText' };
  }

  return {
    record: () => {
      audioContext();
      return voice.start();
    },
    finish: voice.finish,
    dropRecording: voice.drop,
    clear: () => {
      Object.assign(draft, { text: '', clip: null });
      voice.drop();
    },
    write: (text) => {
      draft.text = text;
      voice.forgetProblem();
    },
    current: () => ({ ...draft, ...voice.current() }),
  };
}
