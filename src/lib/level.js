export const LEVEL_FLOOR_DECIBELS = -60;
const CLIP_DECIBELS = -1;
const SPEECH_DECIBELS = -45;
const SPEECH_WINDOW_SECONDS = 0.02;
const SPEECH_MARGIN_SECONDS = 0.1;

export function rmsOf(samples) {
  if (!samples.length) return 0;
  let sumOfSquares = 0;
  for (const sample of samples) sumOfSquares += sample * sample;
  return Math.sqrt(sumOfSquares / samples.length);
}

export function toDecibels(amplitude) {
  return amplitude > 0 ? 20 * Math.log10(amplitude) : -Infinity;
}

export function meterFraction(decibels) {
  if (Number.isNaN(decibels) || decibels === -Infinity) return 0;
  return Math.min(1, Math.max(0, 1 - decibels / LEVEL_FLOOR_DECIBELS));
}

export function isClipping(peakDecibels) {
  return peakDecibels >= CLIP_DECIBELS;
}

export function createLevelHold({ holdMs, fallDecibelsPerSecond }) {
  let heldDecibels = -Infinity;
  let heldAt = 0;

  function update(decibels, at) {
    const fallen = heldDecibels - (Math.max(0, at - heldAt - holdMs) / 1000) * fallDecibelsPerSecond;
    if (decibels >= fallen) {
      heldDecibels = decibels;
      heldAt = at;
      return decibels;
    }
    return fallen;
  }

  function reset() {
    heldDecibels = -Infinity;
    heldAt = 0;
  }

  return { update, reset };
}

export function speechRange(samples, sampleRate) {
  const windowLength = Math.max(1, Math.round(SPEECH_WINDOW_SECONDS * sampleRate));
  const margin = Math.round(SPEECH_MARGIN_SECONDS * sampleRate);
  let firstLoud = null;
  let loudEnd = 0;
  for (let i = 0; i < samples.length; i += windowLength) {
    const window = samples.subarray(i, i + windowLength);
    if (toDecibels(rmsOf(window)) < SPEECH_DECIBELS) continue;
    firstLoud ??= i;
    loudEnd = i + window.length;
  }
  return firstLoud === null ? null : { start: Math.max(0, firstLoud - margin), end: Math.min(samples.length, loudEnd + margin) };
}
