import { decodeClip } from '../audio/clip.js';
import { canRecordQuestions, recognizesOnDevice, startQuestionRecorder } from '../audio/question-recorder.js';
import { systemClock } from '../lib/clock.js';

const LONGEST_RECORDING_MS = 60_000;

export function createQuestionDraft({ openMicrophone, audioContext, language, onChange, clock = systemClock }) {
  const canRecord = canRecordQuestions();
  const draft = { text: '', clip: null, partial: '', problemKey: '' };
  let phase = 'typing';
  let recorder = null;
  let recordingLimit = null;
  let isUnusable = false;
  let hasRecorded = false;
  let attempt = 0;

  function change(fields) {
    Object.assign(draft, fields);
    onChange();
  }

  function setPhase(next, fields = {}) {
    phase = next;
    change(fields);
  }

  function outcomeOf({ text, failure, buffer, bytes, mimeType }) {
    if (failure || (text && !buffer)) {
      isUnusable = true;
      return { ...(text && { text, clip: null }), problemKey: 'compare.voiceUnusable' };
    }
    if (!buffer) return { problemKey: 'compare.noSpeech' };
    const clip = { bytes, mimeType, durationMs: Math.round(buffer.duration * 1000) };
    const writtenText = draft.clip ? '' : draft.text;
    return { text: text || writtenText, clip, problemKey: text || writtenText ? '' : 'compare.noText' };
  }

  async function finish() {
    if (phase !== 'recording') return;
    const ownAttempt = attempt;
    clock.clearTimeout(recordingLimit);
    setPhase('preparing');
    const recorded = await recorder.stop();
    if (ownAttempt !== attempt) return;
    const buffer = await decodeClip(audioContext(), recorded.bytes);
    if (ownAttempt === attempt) setPhase('typing', { ...outcomeOf({ ...recorded, buffer }), partial: '' });
  }

  async function record() {
    if (phase !== 'typing' || !canRecord || isUnusable) return;
    attempt += 1;
    const ownAttempt = attempt;
    const spokenLanguage = language();
    audioContext();
    setPhase('preparing', { partial: '', problemKey: '' });
    let stream;
    try {
      stream = await openMicrophone();
    } catch (error) {
      if (ownAttempt === attempt) setPhase('typing', { problemKey: error.message });
      return;
    }
    const isOnDevice = await recognizesOnDevice(spokenLanguage);
    if (ownAttempt !== attempt) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    hasRecorded = true;
    recorder = startQuestionRecorder({
      stream,
      language: spokenLanguage,
      isOnDevice,
      onText: (partial) => ownAttempt === attempt && change({ partial }),
      onBroken: finish,
      clock,
    });
    recordingLimit = clock.setTimeout(finish, LONGEST_RECORDING_MS);
    setPhase('recording');
  }

  function dropRecording(fields = {}) {
    if (phase === 'recording') recorder.stop();
    clock.clearTimeout(recordingLimit);
    attempt += 1;
    setPhase('typing', { partial: '', problemKey: '', ...fields });
  }

  return {
    record,
    finish,
    dropRecording: () => dropRecording(),
    clear: () => dropRecording({ text: '', clip: null }),
    write: (text) => change({ text, problemKey: '' }),
    current: () => ({ ...draft, phase, canRecord: canRecord && !isUnusable, isSupported: canRecord, isUnusable, hasRecorded }),
  };
}
