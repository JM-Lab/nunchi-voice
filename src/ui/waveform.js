import { LEVEL_FLOOR_DECIBELS, createLevelHold, isClipping, meterFraction, rmsOf, toDecibels } from '../lib/level.js';
import { peakOf } from '../lib/pcm.js';
import { fitCanvas } from './canvas.js';
import { element } from './dom.js';
import { icon } from './icons.js';
import { onRewrite, say } from './words.js';

const COLUMN_WIDTH_PX = 3;
const MIN_BAR_PX = 1;
const COLUMN_INTERVAL_MS = 33;
const MOST_PEAKS = 2000;
const WAVE_GAIN = 2.5;
const FILL_HOLD = { holdMs: 0, fallDecibelsPerSecond: 90 };
const PEAK_HOLD = { holdMs: 1000, fallDecibelsPerSecond: 30 };
const SILENT_LEVEL = { fillDecibels: -Infinity, peakDecibels: -Infinity };

function percent(fraction) {
  return `${(fraction * 100).toFixed(1)}%`;
}

export function createWaveform(container, { translate, titleKey, iconName }) {
  const canvas = element('canvas', { className: 'waveform-canvas' });
  const status = element('span', { className: 'waveform-status' }, () => translate('audio.idle'));
  const levelValue = element('span', { className: 'level-value' });
  const levelFill = element('div', { className: 'level-fill' });
  const levelPeak = element('div', { className: 'level-peak' });
  const meter = element(
    'div',
    {
      className: 'level-meter',
      role: 'meter',
      'aria-label': () => translate('audio.level'),
      'aria-valuemin': LEVEL_FLOOR_DECIBELS,
      'aria-valuemax': 0,
    },
    [levelFill, levelPeak],
  );
  const drawing = canvas.getContext('2d');
  const fillHold = createLevelHold(FILL_HOLD);
  const peakHold = createLevelHold(PEAK_HOLD);
  let source = null;
  let frameRequest = null;
  let sampleTimer = null;
  let dirty = false;
  let peaks = [];
  let scratch = null;
  let elapsedMs = 0;
  let level = SILENT_LEVEL;

  container.replaceChildren(
    element('div', { className: 'waveform-head' }, [
      element('span', { className: 'waveform-title' }, [icon(iconName), () => translate(titleKey)]),
      status,
      levelValue,
    ]),
    element('div', { className: 'waveform-body' }, [canvas, meter]),
  );

  function drawWave() {
    if (!canvas.clientWidth) return;
    const { scale } = fitCanvas(canvas);
    const columnCount = Math.max(1, Math.floor(canvas.clientWidth / COLUMN_WIDTH_PX));
    while (peaks.length < columnCount) peaks.unshift(0);
    if (peaks.length > columnCount) peaks = peaks.slice(peaks.length - columnCount);
    drawing.clearRect(0, 0, canvas.width, canvas.height);
    drawing.fillStyle = getComputedStyle(canvas).color;
    const middle = canvas.height / 2;
    peaks.forEach((peak, column) => {
      const barHeight = Math.max(MIN_BAR_PX * scale, Math.min(1, peak * WAVE_GAIN) * canvas.height);
      drawing.fillRect(column * COLUMN_WIDTH_PX * scale, middle - barHeight / 2, (COLUMN_WIDTH_PX - 1) * scale, barHeight);
    });
  }

  function showLevel() {
    const audible = level.fillDecibels > LEVEL_FLOOR_DECIBELS;
    levelFill.style.height = percent(meterFraction(level.fillDecibels));
    levelPeak.style.bottom = percent(meterFraction(level.peakDecibels));
    meter.dataset.clipping = String(isClipping(level.peakDecibels));
    meter.setAttribute('aria-valuenow', String(Math.round(Math.min(0, Math.max(LEVEL_FLOOR_DECIBELS, level.fillDecibels)))));
    levelValue.textContent = audible ? translate('audio.levelValue', { decibels: Math.round(level.fillDecibels) }) : translate('audio.levelSilent');
  }

  function sample() {
    source.analyser.getFloatTimeDomainData(scratch);
    const peak = peakOf(scratch);
    elapsedMs += COLUMN_INTERVAL_MS;
    peaks.push(peak);
    if (peaks.length > MOST_PEAKS) peaks.shift();
    level = {
      fillDecibels: fillHold.update(toDecibels(rmsOf(scratch)), elapsedMs),
      peakDecibels: peakHold.update(toDecibels(peak), elapsedMs),
    };
    dirty = true;
  }

  function frame() {
    frameRequest = requestAnimationFrame(frame);
    if (!dirty) return;
    dirty = false;
    drawWave();
    showLevel();
    status.textContent = source.describe(translate);
  }

  function detach() {
    if (frameRequest !== null) cancelAnimationFrame(frameRequest);
    clearInterval(sampleTimer);
    frameRequest = null;
    sampleTimer = null;
    source = null;
    dirty = false;
    elapsedMs = 0;
    level = SILENT_LEVEL;
    fillHold.reset();
    peakHold.reset();
    showLevel();
    say(status, () => translate('audio.idle'));
  }

  function attach(nextSource) {
    detach();
    source = nextSource;
    scratch = new Float32Array(source.analyser.fftSize);
    peaks = [];
    sampleTimer = setInterval(sample, COLUMN_INTERVAL_MS);
    frameRequest = requestAnimationFrame(frame);
  }

  onRewrite(levelValue, 'level', showLevel);
  drawWave();
  showLevel();
  return { attach, detach };
}
