import { downsample, encodePcm16Base64 } from '../lib/pcm.js';

const WORKLET_NAME = 'pcm-capture';

export function createChunker({ sourceRate, targetRate, chunkMs, onChunk }) {
  const samplesPerChunk = Math.round((sourceRate * chunkMs) / 1000);
  let pending = [];
  let pendingCount = 0;

  function push(frame) {
    pending.push(frame);
    pendingCount += frame.length;
    if (pendingCount < samplesPerChunk) return;
    const joined = new Float32Array(pendingCount);
    let offset = 0;
    for (const part of pending) {
      joined.set(part, offset);
      offset += part.length;
    }
    pending = [];
    pendingCount = 0;
    onChunk(encodePcm16Base64(downsample(joined, sourceRate, targetRate)));
  }

  return { push };
}

export async function startPcmCapture(stream, { context, workletUrl, targetRate, chunkMs = 100, onChunk }) {
  await context.audioWorklet.addModule(workletUrl);
  const source = context.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(context, WORKLET_NAME);
  const silentSink = context.createGain();
  silentSink.gain.value = 0;
  const chunker = createChunker({ sourceRate: context.sampleRate, targetRate, chunkMs, onChunk });
  node.port.onmessage = (event) => chunker.push(event.data);
  source.connect(node);
  node.connect(silentSink);
  silentSink.connect(context.destination);
  return {
    stop: () => {
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
      silentSink.disconnect();
    },
  };
}
