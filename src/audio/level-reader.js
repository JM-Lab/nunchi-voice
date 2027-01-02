import { rmsOf, toDecibels } from '../lib/level.js';

const AUDIBLE_DECIBELS = -50;

export function createLevelReader() {
  let analyser = null;
  let samples = null;

  function isAudible() {
    if (!analyser) return false;
    analyser.getFloatTimeDomainData(samples);
    return toDecibels(rmsOf(samples)) > AUDIBLE_DECIBELS;
  }

  return {
    attach: (source) => {
      analyser = source.analyser;
      samples = new Float32Array(analyser.fftSize);
    },
    detach: () => {
      analyser = null;
    },
    isAudible,
  };
}
