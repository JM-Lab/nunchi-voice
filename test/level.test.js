import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVEL_FLOOR_DECIBELS, createLevelHold, isClipping, meterFraction, rmsOf, speechRange, toDecibels } from '../src/lib/level.js';

test('rms is the root of the mean square and silence is zero', () => {
  assert.equal(rmsOf(new Float32Array(0)), 0);
  assert.equal(rmsOf(new Float32Array(8)), 0);
  assert.equal(rmsOf(Float32Array.from([0.5, -0.5, 0.5, -0.5])), 0.5);
  assert.ok(Math.abs(rmsOf(Float32Array.from([1, 0, -1, 0])) - Math.SQRT1_2) < 1e-6);
});

test('decibels are relative to full scale and silence is minus infinity', () => {
  assert.equal(toDecibels(1), 0);
  assert.ok(Math.abs(toDecibels(0.5) + 6.0206) < 1e-3);
  assert.ok(Math.abs(toDecibels(0.001) + 60) < 1e-9);
  assert.equal(toDecibels(0), -Infinity);
});

test('the meter runs from the floor to full scale and never leaves that range', () => {
  assert.equal(meterFraction(LEVEL_FLOOR_DECIBELS), 0);
  assert.equal(meterFraction(LEVEL_FLOOR_DECIBELS / 2), 0.5);
  assert.equal(meterFraction(0), 1);
  assert.equal(meterFraction(6), 1);
  assert.equal(meterFraction(-200), 0);
  assert.equal(meterFraction(-Infinity), 0);
  assert.equal(meterFraction(NaN), 0);
});

test('a peak within a decibel of full scale counts as clipping', () => {
  assert.equal(isClipping(-30), false);
  assert.equal(isClipping(-1.1), false);
  assert.equal(isClipping(-1), true);
  assert.equal(isClipping(0), true);
  assert.equal(isClipping(-Infinity), false);
});

test('a held level follows rises at once, waits, then falls at its rate', () => {
  const hold = createLevelHold({ holdMs: 1000, fallDecibelsPerSecond: 20 });
  assert.equal(hold.update(-Infinity, 0), -Infinity);
  assert.equal(hold.update(-10, 100), -10);
  assert.equal(hold.update(-40, 600), -10, 'still holding');
  assert.equal(hold.update(-40, 1100), -10, 'the hold ends exactly here');
  assert.equal(hold.update(-40, 1600), -20, 'half a second of falling');
  assert.equal(hold.update(-15, 1700), -15, 'a louder sample takes over');
  assert.equal(hold.update(-Infinity, 60_000), -1161, 'silence keeps falling and the meter clamps it');
  hold.reset();
  assert.equal(hold.update(-50, 0), -50);
});

test('a hold without a wait is a plain release', () => {
  const release = createLevelHold({ holdMs: 0, fallDecibelsPerSecond: 90 });
  release.update(-6, 0);
  assert.ok(Math.abs(release.update(-60, 100) + 15) < 1e-9);
});

test('speech is found with a margin on both sides, never past the sound, and silence has none', () => {
  const sampleRate = 1000;
  const soundWith = (start, end) => Float32Array.from({ length: 2000 }, (unused, index) => (index >= start && index < end ? 0.5 : 0));
  const { start, end } = speechRange(soundWith(800, 1200), sampleRate);
  assert.deepEqual([start, end], [700, 1300]);
  assert.deepEqual(speechRange(soundWith(0, 2000), sampleRate), { start: 0, end: 2000 });
  assert.equal(speechRange(soundWith(0, 0), sampleRate), null);
});
