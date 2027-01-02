import { decodePcm16Base64 } from '../lib/pcm.js';
import { createPcmPlayer } from './pcm-player.js';
import { createStreamMonitor } from './stream-monitor.js';

const NO_VIEW = { attach: () => {}, detach: () => {} };

export function createSessionAudio({ modelWaveform = NO_VIEW, micWaveform = NO_VIEW, audioContext = null } = {}) {
  let context = null;
  let player = null;
  let remoteMonitor = null;
  let micMonitor = null;
  let muted = false;

  function beginPcmPlayback() {
    player = createPcmPlayer({ audioContext });
    player.setMuted(muted);
    player.resume();
    modelWaveform.attach(player);
  }

  function beginLive() {
    context = audioContext ?? new AudioContext();
    context.resume().catch(() => {});
  }

  function attachRemoteStream(stream) {
    remoteMonitor?.close();
    remoteMonitor = createStreamMonitor(stream, { context, playThroughElement: true });
    remoteMonitor.setMuted(muted);
    modelWaveform.attach(remoteMonitor);
  }

  function attachMicrophone(stream) {
    micMonitor?.close();
    micMonitor = createStreamMonitor(stream, { context });
    micWaveform.attach(micMonitor);
  }

  function setMuted(nextMuted) {
    muted = nextMuted;
    player?.setMuted(muted);
    remoteMonitor?.setMuted(muted);
  }

  function end() {
    modelWaveform.detach();
    micWaveform.detach();
    player?.close();
    remoteMonitor?.close();
    micMonitor?.close();
    if (!audioContext) context?.close().catch(() => {});
    context = null;
    player = null;
    remoteMonitor = null;
    micMonitor = null;
  }

  return {
    liveContext: () => context,
    beginPcmPlayback,
    beginLive,
    attachRemoteStream,
    attachMicrophone,
    enqueuePcm: (pcmBase64) => player?.enqueue(decodePcm16Base64(pcmBase64)),
    flush: () => player?.flush(),
    setMuted,
    end,
  };
}
