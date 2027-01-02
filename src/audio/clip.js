import { speechRange } from '../lib/level.js';

function cut(context, buffer, { start, end }) {
  const trimmed = context.createBuffer(1, end - start, buffer.sampleRate);
  trimmed.copyToChannel(buffer.getChannelData(0).slice(start, end), 0);
  return trimmed;
}

export async function decodeClip(context, bytes) {
  let buffer;
  try {
    buffer = await context.decodeAudioData(bytes.slice(0));
  } catch {
    return null;
  }
  const range = speechRange(buffer.getChannelData(0), buffer.sampleRate);
  return range ? cut(context, buffer, range) : null;
}
