export function mirroredRing(samples, pointCount) {
  const half = Math.ceil(pointCount / 2);
  const windowSize = Math.max(1, Math.floor(samples.length / half));
  const halfRing = new Float32Array(half);
  for (let i = 0; i < half; i++) {
    let sum = 0;
    for (let j = 0; j < windowSize; j++) sum += samples[i * windowSize + j] ?? 0;
    halfRing[i] = sum / windowSize;
  }
  const ring = new Float32Array(pointCount);
  for (let i = 0; i < pointCount; i++) ring[i] = halfRing[i < half ? i : pointCount - 1 - i];
  return ring;
}

export function easeToward(current, target, rate) {
  for (let i = 0; i < current.length; i++) current[i] += (target[i] - current[i]) * rate;
  return current;
}

export function createRippleField({ lifeMs, onsetDecibels, minGapMs }) {
  const ripples = [];
  const lastSpawnAt = new Map();
  const wasLoud = new Map();

  function feed(kind, decibels, at) {
    const loud = decibels > onsetDecibels;
    const rising = loud && !wasLoud.get(kind);
    const sustained = loud && at - (lastSpawnAt.get(kind) ?? -Infinity) >= minGapMs;
    wasLoud.set(kind, loud);
    if (!rising && !sustained) return;
    lastSpawnAt.set(kind, at);
    ripples.push({ kind, bornAt: at, strength: Math.min(1, (decibels - onsetDecibels) / -onsetDecibels + 0.35) });
  }

  function active(at) {
    while (ripples.length && at - ripples[0].bornAt >= lifeMs) ripples.shift();
    return ripples.map((ripple) => ({ kind: ripple.kind, strength: ripple.strength, progress: (at - ripple.bornAt) / lifeMs }));
  }

  return { feed, active };
}

export function bandLevels(spectrum, bandCount, usedFraction) {
  const usedBins = Math.max(bandCount, Math.floor(spectrum.length * usedFraction));
  const binsPerBand = Math.floor(usedBins / bandCount);
  const bands = new Float32Array(bandCount);
  for (let i = 0; i < bandCount; i++) {
    let sum = 0;
    for (let j = 0; j < binsPerBand; j++) sum += spectrum[i * binsPerBand + j] ?? 0;
    bands[i] = Math.min(1, sum / binsPerBand / 255);
  }
  return bands;
}
