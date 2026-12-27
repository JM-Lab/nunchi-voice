import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandLevels, createRippleField, easeToward, mirroredRing } from '../src/lib/voice-visual.js';

const RIPPLES = { lifeMs: 1000, onsetDecibels: -40, minGapMs: 300 };

test('a ring averages the samples into points and mirrors them so the loop has no seam', () => {
  const samples = Float32Array.from([0.1, 0.3, 0.5, 0.7, -0.2, -0.4, 0, 0]);
  const ring = mirroredRing(samples, 8);
  assert.deepEqual(
    Array.from(ring).map((value) => Number(value.toFixed(2))),
    [0.2, 0.6, -0.3, 0, 0, -0.3, 0.6, 0.2],
  );
  for (let i = 0; i < ring.length; i++) assert.equal(ring[i], ring[ring.length - 1 - i]);
  assert.equal(mirroredRing(new Float32Array(4), 96).length, 96, 'short input still fills every point');
});

test('easing moves each point part of the way to its target, in place', () => {
  const current = Float32Array.from([0, 1, -1]);
  const eased = easeToward(current, Float32Array.from([1, 1, 1]), 0.25);
  assert.equal(eased, current);
  assert.deepEqual(Array.from(current), [0.25, 1, -0.5]);
});

test('a ripple starts when speech begins and again while it goes on, not while it is quiet', () => {
  const field = createRippleField(RIPPLES);
  field.feed('model', -60, 0);
  field.feed('model', -Infinity, 50);
  assert.equal(field.active(50).length, 0);
  field.feed('model', -20, 100);
  field.feed('model', -20, 200);
  assert.equal(field.active(200).length, 1, 'a loud start makes one ripple and the gap holds the next');
  field.feed('model', -20, 400);
  field.feed('user', -30, 400);
  assert.deepEqual(
    field.active(400).map((ripple) => ripple.kind),
    ['model', 'model', 'user'],
  );
});

test('ripples grow with time, are stronger for louder sound and disappear after their life', () => {
  const field = createRippleField(RIPPLES);
  field.feed('model', -38, 0);
  field.feed('user', -2, 0);
  const [quiet, loud] = field.active(250);
  assert.equal(quiet.progress, 0.25);
  assert.ok(loud.strength > quiet.strength);
  assert.ok(loud.strength <= 1);
  assert.equal(field.active(999).length, 2);
  assert.equal(field.active(1000).length, 0);
});

test('band levels average the low part of the spectrum into equal bands between zero and one', () => {
  const spectrum = Uint8Array.from([255, 255, 51, 51, 0, 0, 200, 200, 200, 200]);
  const bands = bandLevels(spectrum, 3, 0.6);
  assert.deepEqual(
    Array.from(bands).map((value) => Number(value.toFixed(2))),
    [1, 0.2, 0],
  );
  assert.equal(bandLevels(new Uint8Array(2), 5, 0.1).length, 5, 'a tiny spectrum still gives every band');
});
