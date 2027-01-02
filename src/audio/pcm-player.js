import { OUTPUT_SAMPLE_RATE } from '../data/engines.js';
import { nextStartTime } from '../lib/pcm.js';
import { createLevelAnalyser } from './analyser.js';

const LEAD_SECONDS = 0.05;
const VOLUME = 0.6;

export function createPcmPlayer({ audioContext = null } = {}) {
  const context = audioContext ?? new AudioContext();
  const analyser = createLevelAnalyser(context);
  const outputGain = context.createGain();
  const playingSources = new Set();
  let queuedUntil = 0;
  let receivedSeconds = 0;

  outputGain.gain.value = VOLUME;
  analyser.connect(outputGain);
  outputGain.connect(context.destination);

  function enqueue(samples) {
    if (samples.length === 0) return;
    const buffer = context.createBuffer(1, samples.length, OUTPUT_SAMPLE_RATE);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(analyser);
    const startTime = nextStartTime(context.currentTime, queuedUntil, LEAD_SECONDS);
    source.start(startTime);
    source.addEventListener('ended', () => playingSources.delete(source));
    playingSources.add(source);
    queuedUntil = startTime + buffer.duration;
    receivedSeconds += buffer.duration;
  }

  function flush() {
    for (const source of playingSources) source.stop();
    playingSources.clear();
    queuedUntil = 0;
  }

  function close() {
    flush();
    outputGain.disconnect();
    if (!audioContext) context.close().catch(() => {});
  }

  return {
    analyser,
    enqueue,
    flush,
    close,
    resume: () => context.resume().catch(() => {}),
    setMuted: (muted) => {
      outputGain.gain.value = muted ? 0 : VOLUME;
    },
    describe: (translate) =>
      translate('audio.status', {
        received: receivedSeconds.toFixed(1),
        buffered: Math.round(Math.max(0, (queuedUntil - context.currentTime) * 1000)),
      }),
  };
}
