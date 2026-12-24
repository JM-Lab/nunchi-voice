import { createLevelAnalyser } from './analyser.js';

export function createStreamMonitor(stream, { context, playThroughElement = false }) {
  const analyser = createLevelAnalyser(context);
  const source = context.createMediaStreamSource(stream);
  source.connect(analyser);
  const startedAt = context.currentTime;
  let audioElement = null;
  if (playThroughElement) {
    audioElement = new Audio();
    audioElement.autoplay = true;
    audioElement.srcObject = stream;
  }

  return {
    analyser,
    setMuted: (muted) => {
      if (audioElement) audioElement.muted = muted;
    },
    describe: (translate) => translate('audio.streamStatus', { seconds: (context.currentTime - startedAt).toFixed(1) }),
    close: () => {
      source.disconnect();
      if (audioElement) audioElement.srcObject = null;
    },
  };
}
