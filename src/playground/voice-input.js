import { canRecordSpeech, recognizesOnDevice, startSpeechRecorder } from '../audio/speech-recorder.js';
import { systemClock } from '../lib/clock.js';
import { stopTracks } from '../lib/media-tracks.js';

const LONGEST_RECORDING_MS = 60_000;

export function createVoiceInput({ openMicrophone, language, keepsSound = false, read = (heard) => heard, onHeard, onChange, clock = systemClock }) {
  const isSupported = canRecordSpeech();
  const state = { phase: 'typing', partial: '', problemKey: '' };
  let recorder = null;
  let listeningLimit = null;
  let isUnusable = false;
  let hasListened = false;
  let attempt = 0;

  function change(fields) {
    Object.assign(state, fields);
    onChange();
  }

  async function finish() {
    if (state.phase !== 'listening') return;
    const ownAttempt = attempt;
    clock.clearTimeout(listeningLimit);
    change({ phase: 'preparing' });
    const heard = await recorder.stop();
    if (ownAttempt !== attempt) return;
    const readable = await read(heard);
    if (ownAttempt !== attempt) return;
    const { problemKey = '', isBroken = false } = onHeard(readable);
    isUnusable = isBroken;
    change({ phase: 'typing', partial: '', problemKey });
  }

  async function start() {
    if (state.phase !== 'typing' || !isSupported || isUnusable) return;
    attempt += 1;
    const ownAttempt = attempt;
    const spokenLanguage = language();
    change({ phase: 'preparing', partial: '', problemKey: '' });
    let stream;
    try {
      stream = await openMicrophone();
    } catch (error) {
      if (ownAttempt === attempt) change({ phase: 'typing', problemKey: error.message });
      return;
    }
    const isOnDevice = await recognizesOnDevice(spokenLanguage);
    if (ownAttempt !== attempt) {
      stopTracks(stream);
      return;
    }
    hasListened = true;
    recorder = startSpeechRecorder({
      stream,
      language: spokenLanguage,
      isOnDevice,
      keepsSound,
      onText: (partial) => ownAttempt === attempt && change({ partial }),
      onBroken: finish,
      clock,
    });
    if (keepsSound) listeningLimit = clock.setTimeout(finish, LONGEST_RECORDING_MS);
    change({ phase: 'listening' });
  }

  function drop() {
    if (state.phase === 'listening') recorder.stop();
    clock.clearTimeout(listeningLimit);
    attempt += 1;
    change({ phase: 'typing', partial: '', problemKey: '' });
  }

  return {
    start,
    finish,
    drop,
    forgetProblem: () => change({ problemKey: '' }),
    current: () => ({ ...state, isSupported, isUnusable, hasListened, canListen: isSupported && !isUnusable }),
  };
}
