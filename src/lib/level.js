export const LEVEL_FLOOR_DECIBELS = -60;
const CLIP_DECIBELS = -1;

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
