const INT16_MAX = 32767;
const BINARY_CHUNK_BYTES = 8192;

export function encodePcm16Base64(samples) {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  samples.forEach((sample, index) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(index * 2, Math.round(clamped * INT16_MAX), true);
  });
  let binary = '';
  for (let i = 0; i < bytes.length; i += BINARY_CHUNK_BYTES) {
    binary += String.fromCharCode(...bytes.subarray(i, i + BINARY_CHUNK_BYTES));
  }
  return btoa(binary);
}

export function decodePcm16Base64(pcmBase64) {
  const binary = atob(pcmBase64);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const samples = new Float32Array(Math.floor(bytes.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / INT16_MAX;
  return samples;
}

export function peakOf(samples) {
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  return peak;
}

export function nextStartTime(currentTime, queuedUntil, leadSeconds) {
  return Math.max(currentTime + leadSeconds, queuedUntil);
}

export function downsample(samples, fromRate, toRate) {
  if (fromRate === toRate) return Float32Array.from(samples);
  const ratio = fromRate / toRate;
  const output = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < output.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += samples[j];
    output[i] = end > start ? sum / (end - start) : 0;
  }
  return output;
}
