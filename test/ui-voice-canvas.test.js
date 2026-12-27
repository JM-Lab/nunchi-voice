import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVoiceCanvas } from '../src/ui/voice-canvas.js';

const FFT_SIZE = 256;
const MODEL_COLOR = 'rgb(31, 98, 83)';
const USER_COLOR = 'rgb(47, 111, 237)';

function createRecordingContext() {
  const calls = [];
  const gradient = { addColorStop: () => {} };
  const recorder = new Proxy(
    {},
    {
      get: (target, name) => {
        if (name in target) return target[name];
        if (name === 'createRadialGradient') return () => gradient;
        return (...args) => calls.push({ name, args });
      },
      set: (target, name, value) => {
        if (name === 'strokeStyle') calls.push({ name, args: [value] });
        target[name] = value;
        return true;
      },
    },
  );
  return { recorder, calls };
}

function setup(options) {
  const { recorder, calls } = createRecordingContext();
  const canvas = { clientWidth: 400, clientHeight: 300, width: 0, height: 0, getContext: () => recorder };
  const colorSources = { model: { color: MODEL_COLOR }, user: { color: USER_COLOR } };
  globalThis.window = { devicePixelRatio: 2 };
  globalThis.getComputedStyle = (source) => ({ color: source.color });
  return { canvas, calls, voice: createVoiceCanvas(canvas, colorSources, options) };
}

function analyserSource(amplitude) {
  return {
    analyser: {
      fftSize: FFT_SIZE,
      getFloatTimeDomainData: (samples) => {
        for (let i = 0; i < samples.length; i++) samples[i] = amplitude * Math.sin(i / 4);
      },
    },
  };
}

function spectrumSource(amplitude, loudness) {
  const source = analyserSource(amplitude);
  source.analyser.frequencyBinCount = FFT_SIZE / 2;
  source.analyser.getByteFrequencyData = (spectrum) => spectrum.fill(loudness);
  return source;
}

const mouthHeights = (calls) => {
  const heights = [];
  for (let i = 0; i < calls.length - 1; i++) {
    const [move, line] = [calls[i], calls[i + 1]];
    if (move.name === 'moveTo' && line.name === 'lineTo' && move.args[0] === line.args[0]) heights.push(line.args[1] - move.args[1]);
  }
  return heights;
};

const strokeColors = (calls) => calls.filter((call) => call.name === 'strokeStyle').map((call) => call.args[0]);

test('silence draws both rings in their own colors, fits the canvas to the screen and makes no ripple', () => {
  const { canvas, calls, voice } = setup();
  voice.draw(1000);
  assert.equal(canvas.width, 800);
  assert.equal(canvas.height, 600);
  assert.equal(calls.filter((call) => call.name === 'arc').length, 0);
  const colors = strokeColors(calls);
  assert.ok(colors.some((color) => color.startsWith('rgba(31, 98, 83,')));
  assert.ok(colors.some((color) => color.startsWith('rgba(47, 111, 237,')));
  assert.equal(voice.lastActiveAt('model'), -Infinity);
});

test('loud model audio marks the model active and sends out a ripple, and a quiet microphone does not', () => {
  const { calls, voice } = setup();
  voice.modelChannel.attach(analyserSource(0.5));
  voice.micChannel.attach(analyserSource(0.0001));
  voice.draw(1000);
  voice.draw(1100);
  assert.equal(voice.lastActiveAt('model'), 1100);
  assert.equal(voice.lastActiveAt('user'), -Infinity);
  assert.ok(
    calls.some((call) => call.name === 'arc'),
    'a ripple is drawn',
  );
});

test('a ripple has faded out by the time it reaches the edge of the canvas', () => {
  const { canvas, calls, voice } = setup();
  voice.modelChannel.attach(analyserSource(0.5));
  for (let now = 1000; now <= 3000; now += 100) voice.draw(now);
  const canvasEdge = Math.min(canvas.width, canvas.height) / 2;
  const ripples = calls.flatMap(({ name, args }, index) => (name === 'arc' ? [{ radius: args[2], color: strokeColors(calls.slice(0, index)).at(-1) }] : []));
  const [inside, beyond] = [ripples.filter(({ radius }) => radius < canvasEdge), ripples.filter(({ radius }) => radius >= canvasEdge)];
  assert.ok(inside.length > 0 && beyond.length > 0);
  assert.ok(inside.every(({ color }) => !color.endsWith(', 0)')));
  assert.ok(beyond.every(({ color }) => color.endsWith(', 0)')));
});

test('a detached channel stops reading its analyser', () => {
  const { voice } = setup();
  let reads = 0;
  const source = analyserSource(0.5);
  const counted = {
    analyser: {
      ...source.analyser,
      getFloatTimeDomainData: (samples) => {
        reads += 1;
        source.analyser.getFloatTimeDomainData(samples);
      },
    },
  };
  voice.modelChannel.attach(counted);
  voice.draw(1000);
  voice.modelChannel.detach();
  voice.draw(1100);
  voice.draw(1200);
  assert.equal(reads, 1);
  assert.equal(voice.lastActiveAt('model'), 1000, 'the last active time is kept for voice mode');
});

test('the flame look draws the flame outlines and a mouth that opens with the model spectrum', () => {
  const quiet = setup();
  quiet.voice.draw(1000);
  const restingMouth = mouthHeights(quiet.calls);
  assert.equal(restingMouth.length, 5, 'the mouth has five bars');
  assert.ok(
    quiet.calls.some((call) => call.name === 'bezierCurveTo'),
    'the flame outline is drawn',
  );

  const speaking = setup();
  speaking.voice.modelChannel.attach(spectrumSource(0.5, 200));
  for (let at = 1000; at <= 2000; at += 100) speaking.voice.draw(at);
  const lastFrame = speaking.calls.slice(speaking.calls.findLastIndex((call) => call.name === 'clearRect'));
  const openMouth = mouthHeights(lastFrame);
  assert.equal(openMouth.length, 5);
  assert.ok(
    openMouth.every((height, index) => height > restingMouth[index]),
    'every bar grows while the model speaks',
  );
});

test('the rings look draws layered rings and no flame, and an unknown look falls back to the flame', () => {
  const rings = setup({ look: 'rings' });
  rings.voice.draw(1000);
  assert.equal(rings.calls.filter((call) => call.name === 'bezierCurveTo').length, 0);
  assert.equal(rings.calls.filter((call) => call.name === 'stroke').length, 6, 'three layers for each of the two rings');

  const unknown = setup({ look: 'missing' });
  unknown.voice.draw(1000);
  assert.ok(unknown.calls.some((call) => call.name === 'bezierCurveTo'));
});
