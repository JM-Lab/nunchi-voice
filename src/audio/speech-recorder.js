import { systemClock } from '../lib/clock.js';
import { stopTracks } from '../lib/media-tracks.js';

const FINAL_WORDS_WAIT_MS = 2000;
const SHORTEST_LISTENING_MS = 1000;
const UNUSABLE_ERRORS = ['network', 'service-not-allowed', 'not-allowed', 'language-not-supported', 'audio-capture'];

const recognitionClass = () => globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition ?? null;

const isUnplugged = (track) => track.readyState === 'ended';

const recognizesGivenTrack = () => typeof recognitionClass()?.available === 'function';

export function canRecordSpeech() {
  return Boolean(globalThis.MediaRecorder && recognizesGivenTrack() && globalThis.navigator?.mediaDevices?.getUserMedia);
}

export async function recognizesOnDevice(language) {
  try {
    return (await recognitionClass().available({ langs: [language], processLocally: true })) === 'available';
  } catch {
    return false;
  }
}

function startRecognition({ track, language, isOnDevice, onText, onBroken, clock }) {
  const recognition = new (recognitionClass())();
  const finalWords = [];
  let latestWords = '';
  let failure = '';
  let isStopping = false;
  let listeningSince = clock.now();
  let settle = null;
  const ended = new Promise((resolve) => {
    settle = resolve;
  });
  const text = () =>
    [...finalWords, latestWords]
      .map((words) => words.trim())
      .filter(Boolean)
      .join(' ');

  function fail(reason) {
    failure = isUnplugged(track) ? '' : reason;
    settle();
    onBroken();
  }

  function takeResults({ results, resultIndex }) {
    const fresh = [...results].slice(resultIndex);
    finalWords.push(...fresh.filter((result) => result.isFinal).map((result) => result[0].transcript));
    latestWords = fresh
      .filter((result) => !result.isFinal)
      .map((result) => result[0].transcript)
      .join('');
    onText(text());
  }

  function listenAgain() {
    if (failure) return;
    if (isStopping || isUnplugged(track)) {
      settle();
      return;
    }
    if (clock.now() - listeningSince < SHORTEST_LISTENING_MS) {
      fail('ended-at-once');
      return;
    }
    listeningSince = clock.now();
    recognition.start(track);
  }

  Object.assign(recognition, { lang: language, continuous: true, interimResults: true });
  if (isOnDevice) recognition.processLocally = true;
  recognition.addEventListener('result', takeResults);
  recognition.addEventListener('error', ({ error }) => UNUSABLE_ERRORS.includes(error) && fail(error));
  recognition.addEventListener('end', listenAgain);
  recognition.start(track);

  async function stop() {
    isStopping = true;
    recognition.stop();
    const limit = clock.setTimeout(settle, FINAL_WORDS_WAIT_MS);
    await ended;
    clock.clearTimeout(limit);
    recognition.abort();
    return { text: text(), failure };
  }

  return { stop };
}

function startRecording(stream) {
  const recorder = new MediaRecorder(stream);
  const pieces = [];
  const stopped = new Promise((resolve) => recorder.addEventListener('stop', resolve));
  recorder.addEventListener('dataavailable', ({ data }) => pieces.push(data));
  recorder.start();

  async function stop() {
    if (recorder.state !== 'inactive') recorder.stop();
    await stopped;
    const recording = new Blob(pieces, { type: recorder.mimeType });
    return { bytes: await recording.arrayBuffer(), mimeType: recorder.mimeType };
  }

  return { stop };
}

export function startSpeechRecorder({ stream, language, isOnDevice, keepsSound, onText, onBroken, clock = systemClock }) {
  const [track] = stream.getTracks();
  const recording = keepsSound ? startRecording(stream) : null;
  const recognition = startRecognition({ track, language, isOnDevice, onText, onBroken, clock });
  track.addEventListener('ended', onBroken);

  async function stop() {
    const [heard, recorded] = await Promise.all([recognition.stop(), recording?.stop()]);
    stopTracks(stream);
    return { ...heard, ...recorded };
  }

  return { stop };
}
