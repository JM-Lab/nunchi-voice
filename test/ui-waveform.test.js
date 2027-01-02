import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { createWaveform } from '../src/ui/waveform.js';
import { installFakeDom } from './helpers/fake-dom.js';

const dom = installFakeDom();
const translate = createTranslator('en');
const FRAME_MS = 16;
const STEP_MS = 1;

Object.assign(globalThis, {
  window: { devicePixelRatio: 2 },
  getComputedStyle: () => ({ color: '#157f52' }),
  requestAnimationFrame: (callback) => setTimeout(callback, FRAME_MS),
  cancelAnimationFrame: (frameId) => clearTimeout(frameId),
});

function createSource() {
  const source = {
    amplitude: 0,
    analyser: {
      fftSize: 1024,
      getFloatTimeDomainData: (target) => {
        for (let i = 0; i < target.length; i++) target[i] = i % 2 === 0 ? source.amplitude : -source.amplitude;
      },
    },
    describe: () => 'received 1.0s',
  };
  return source;
}

function setup(timers) {
  timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const advance = (milliseconds) => {
    for (let elapsed = 0; elapsed < milliseconds; elapsed += STEP_MS) timers.tick(STEP_MS);
  };
  const container = dom.container('div');
  const waveform = createWaveform(container, { translate, titleKey: 'audio.modelTitle', iconName: 'speaker' });
  const meter = container.querySelector('.level-meter');
  return {
    advance,
    container,
    waveform,
    meter,
    fill: container.querySelector('.level-fill'),
    peak: container.querySelector('.level-peak'),
    levelText: () => container.querySelector('.level-value').textContent,
    statusText: () => container.querySelector('.waveform-status').textContent,
  };
}

test('before any audio the meter is empty and labelled for screen readers', (context) => {
  const view = setup(context.mock.timers);
  assert.equal(view.container.querySelector('.waveform-title').textContent, 'Model audio');
  assert.equal(view.container.querySelector('.waveform-title').querySelector('svg').dataset.icon, 'speaker');
  assert.equal(view.statusText(), 'no audio yet');
  assert.equal(view.levelText(), 'silent');
  assert.equal(view.meter.getAttribute('role'), 'meter');
  assert.equal(view.meter.getAttribute('aria-label'), 'Sound level');
  assert.equal(view.meter.getAttribute('aria-valuemin'), '-60');
  assert.equal(view.meter.getAttribute('aria-valuemax'), '0');
  assert.equal(view.meter.getAttribute('aria-valuenow'), '-60');
  assert.equal(view.fill.style.height, '0.0%');
});

test('the meter follows the loudness and keeps the last peak for a moment', (context) => {
  const view = setup(context.mock.timers);
  const source = createSource();
  view.waveform.attach(source);
  source.amplitude = 0.1;
  view.advance(100);
  assert.equal(view.levelText(), '-20 dB');
  assert.equal(view.meter.getAttribute('aria-valuenow'), '-20');
  assert.equal(view.fill.style.height, '66.7%');
  assert.equal(view.peak.style.bottom, '66.7%');
  assert.equal(view.meter.dataset.clipping, 'false');
  assert.equal(view.statusText(), 'received 1.0s');
  source.amplitude = 0.7;
  view.advance(100);
  assert.equal(view.levelText(), '-3 dB');
  assert.equal(view.meter.dataset.clipping, 'false');
  source.amplitude = 0;
  view.advance(500);
  const releasing = Number.parseInt(view.levelText(), 10);
  assert.ok(releasing < -40 && releasing > -50, `the bar releases instead of dropping at once: ${view.levelText()}`);
  assert.equal(view.peak.style.bottom, '94.8%', 'the peak mark is still held');
  view.advance(1000);
  assert.equal(view.levelText(), 'silent');
  view.waveform.detach();
});

test('detaching stops sampling and clears the meter', (context) => {
  const view = setup(context.mock.timers);
  const source = createSource();
  source.amplitude = 1;
  view.waveform.attach(source);
  view.advance(100);
  assert.equal(view.levelText(), '0 dB');
  assert.equal(view.meter.dataset.clipping, 'true');
  view.waveform.detach();
  assert.equal(view.levelText(), 'silent');
  assert.equal(view.fill.style.height, '0.0%');
  assert.equal(view.meter.dataset.clipping, 'false');
  assert.equal(view.statusText(), 'no audio yet');
  source.amplitude = 0.5;
  view.advance(500);
  assert.equal(view.levelText(), 'silent');
});

test('a wave nobody can see right now keeps its past', (context) => {
  const { waveform, container, advance } = setup(context.mock.timers);
  const canvas = container.querySelector('canvas');
  const source = createSource();
  const heightsDrawn = [];
  canvas.getContext('2d').fillRect = (left, top, width, height) => heightsDrawn.push(height);
  source.amplitude = 0.3;
  waveform.attach(source);
  advance(500);
  source.amplitude = 0;
  canvas.clientWidth = 0;
  advance(500);
  canvas.clientWidth = 300;
  heightsDrawn.length = 0;
  advance(50);
  assert.ok(heightsDrawn.some((height) => height > 10));
  waveform.detach();
});
