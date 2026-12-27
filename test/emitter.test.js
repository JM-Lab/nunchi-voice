import { test } from 'node:test';
import assert from 'node:assert/strict';
import { systemClock } from '../src/lib/clock.js';
import { createEmitter } from '../src/lib/emitter.js';

test('every listener of an event gets the payload and other events stay quiet', () => {
  const emitter = createEmitter();
  const heard = [];
  emitter.on('event', (payload) => heard.push(['first', payload]));
  emitter.on('event', (payload) => heard.push(['second', payload]));
  emitter.on('raw', (payload) => heard.push(['raw', payload]));
  emitter.emit('event', 1);
  emitter.emit('nobody listens', 2);
  assert.deepEqual(heard, [
    ['first', 1],
    ['second', 1],
  ]);
});

test('a listener stops hearing once it unsubscribes', () => {
  const emitter = createEmitter();
  const heard = [];
  const unsubscribe = emitter.on('event', (payload) => heard.push(payload));
  emitter.emit('event', 'a');
  unsubscribe();
  emitter.emit('event', 'b');
  assert.deepEqual(heard, ['a']);
});

test('the system clock moves forward and its timers fire and cancel', async () => {
  const startedAt = systemClock.now();
  const fired = [];
  const cancelled = systemClock.setTimeout(() => fired.push('cancelled'), 1);
  systemClock.clearTimeout(cancelled);
  const interval = systemClock.setInterval(() => fired.push('tick'), 1);
  await new Promise((resolve) => systemClock.setTimeout(resolve, 20));
  systemClock.clearInterval(interval);
  assert.ok(systemClock.now() > startedAt);
  assert.ok(fired.length > 0 && fired.every((name) => name === 'tick'));
});
