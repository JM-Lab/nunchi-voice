import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAdapter } from '../src/adapters/index.js';
import { MODEL_PRICES } from '../src/data/engines.js';
import { mockContentFor } from '../src/i18n/mock-content.js';
import { defaultSettings } from '../src/lib/fields.js';
import { createSessionRunner } from '../src/playground/session-runner.js';
import { createManualClock } from './helpers/manual-clock.js';

const WHOLE_DIALOGUE_MS = 60_000;

function fakeSessionAudio() {
  const calls = [];
  const note =
    (name) =>
    (...args) => {
      calls.push(args.length ? [name, ...args] : [name]);
    };
  return {
    calls,
    names: () => calls.map(([name]) => name),
    liveContext: () => ({ state: 'running' }),
    beginPcmPlayback: note('beginPcmPlayback'),
    beginLive: note('beginLive'),
    attachRemoteStream: note('attachRemoteStream'),
    attachMicrophone: note('attachMicrophone'),
    enqueuePcm: () => calls.push(['enqueuePcm']),
    flush: note('flush'),
    setMuted: note('setMuted'),
    end: note('end'),
  };
}

function runnerFor(adapterId, { credential = async () => ({ apiKey: 'runner-test-key' }) } = {}) {
  const clock = createManualClock();
  const sessionAudio = fakeSessionAudio();
  const adapter = findAdapter(adapterId);
  const settings = defaultSettings(adapter.fields);
  const seen = { events: [], raws: [], costs: [], records: [], signals: [] };
  const runner = createSessionRunner({
    sessionAudio,
    credentials: {
      resolve: (request) => {
        seen.signals.push(request.signal);
        return credential(request);
      },
    },
    pricesFor: (model) => MODEL_PRICES[model] ?? null,
    workletUrl: 'https://example.test/pcm-capture-worklet.js',
    demoContent: () => mockContentFor('en'),
    onEvent: (event, summary) => seen.events.push({ event, summary }),
    onRaw: (entry) => seen.raws.push(entry),
    onCost: (cost) => seen.costs.push(cost),
    onEnd: (record) => seen.records.push(record),
    clock,
  });
  const start = (connectionMode = 'mock') =>
    runner.start({
      connectionMode,
      platformId: adapter.platformId,
      adapter,
      settings,
      micSettings: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  const states = () => seen.events.filter(({ event }) => event.type === 'state').map(({ event }) => event.state);
  return { clock, sessionAudio, adapter, settings, seen, runner, start, states };
}

test('before any session the runner is idle with empty measures', () => {
  const { runner } = runnerFor('openai-realtime');
  assert.equal(runner.isActive(), false);
  assert.equal(runner.state(), 'idle');
  assert.equal(runner.cost(), null);
  assert.equal(runner.summary().botTurns, 0);
  assert.equal(runner.sendText('hello'), false);
  assert.equal(runner.canMuteMicrophone(), false);
  runner.stop();
  runner.stop({ immediate: true });
  assert.equal(runner.state(), 'idle', 'stopping nothing changes nothing');
});

test('a demo session plays through the runner and ends as one record', () => {
  const { clock, sessionAudio, seen, runner, start, states } = runnerFor('openai-realtime');
  start();
  assert.equal(runner.isActive(), true);
  assert.equal(runner.state(), 'connecting');
  assert.deepEqual(sessionAudio.names(), ['beginPcmPlayback']);
  clock.advance(WHOLE_DIALOGUE_MS);
  assert.equal(runner.state(), 'ready');
  assert.equal(runner.summary().botTurns, 4);
  assert.ok(runner.cost() > 0);
  assert.equal(seen.costs.at(-1), runner.cost());
  assert.ok(sessionAudio.names().includes('enqueuePcm'), 'the model sound reaches the player');
  assert.ok(sessionAudio.names().includes('flush'), 'an interruption drops the queued sound');
  assert.ok(seen.raws.length > 20);
  runner.stop();
  assert.equal(runner.isActive(), false);
  assert.equal(runner.state(), 'closed');
  assert.deepEqual(states().slice(-2), ['ready', 'closed']);
  assert.deepEqual(sessionAudio.calls.slice(-2), [['end'], ['setMuted', false]]);
  assert.equal(seen.records.length, 1);
  const [record] = seen.records;
  assert.equal(record.adapterId, 'openai-realtime');
  assert.equal(record.connectionMode, 'mock');
  assert.equal(record.turns.length, 8);
  assert.equal(record.cost, runner.cost());
  assert.equal(clock.pendingCount(), 0);
});

test('an engine that says goodbye stays in the closing state with its sound muted until the server answers', () => {
  const { clock, sessionAudio, seen, runner, start, states } = runnerFor('openai-live');
  start();
  clock.advance(3000);
  runner.toggleSound();
  runner.toggleSound();
  runner.stop();
  assert.equal(runner.state(), 'closing');
  assert.equal(runner.isActive(), true, 'the session is still there while it finishes');
  assert.deepEqual(sessionAudio.calls.at(-1), ['setMuted', true]);
  assert.equal(seen.records.length, 0);
  clock.advance(200);
  assert.equal(runner.state(), 'closed');
  assert.equal(runner.isActive(), false);
  assert.deepEqual(states().slice(-3), ['ready', 'closing', 'closed']);
  assert.deepEqual(sessionAudio.calls.slice(-2), [['end'], ['setMuted', false]], 'the sound comes back as the person left it');
  assert.equal(seen.records.length, 1);
  assert.ok(seen.raws.some((entry) => entry.direction === 'client' && entry.message.type === 'session.close'));
});

test('a muted speaker stays muted after the session, and the microphone mute starts fresh each time', () => {
  const { clock, sessionAudio, runner, start } = runnerFor('gemini-live');
  runner.toggleSound();
  assert.equal(runner.soundMuted(), true);
  assert.deepEqual(sessionAudio.calls.at(-1), ['setMuted', true]);
  start();
  clock.advance(1000);
  runner.toggleMicrophone();
  assert.equal(runner.micMuted(), true);
  runner.stop();
  assert.deepEqual(sessionAudio.calls.at(-1), ['setMuted', true]);
  start();
  assert.equal(runner.micMuted(), false);
  runner.stop({ immediate: true });
});

test('stopping while still connecting leaves no record and nothing scheduled', () => {
  const { clock, seen, runner, start } = runnerFor('gemini-live');
  start();
  runner.stop();
  assert.equal(runner.state(), 'closed');
  assert.deepEqual(seen.records, [null], 'an empty session is not kept');
  assert.equal(clock.pendingCount(), 0);
  clock.advance(WHOLE_DIALOGUE_MS);
  assert.equal(seen.events.at(-1).event.state, 'closed');
});

test('typed text and live settings go to the running session', () => {
  const { clock, seen, runner, start, settings } = runnerFor('openai-realtime');
  start();
  clock.advance(500);
  assert.equal(runner.sendText('hello'), true);
  assert.ok(seen.raws.some((entry) => entry.message.type === 'conversation.item.create'));
  assert.deepEqual(runner.applySettings({ ...settings, silenceDurationMs: 900 }), { applied: true, restartKeys: [] });
  assert.deepEqual(runner.applySettings({ ...settings, silenceDurationMs: 900, voice: 'cedar' }), { applied: false, restartKeys: ['voice'] });
  runner.stop();
});

test('a live session that cannot get a credential fails, ends by itself and can be started again', async () => {
  const { sessionAudio, seen, runner, start, states } = runnerFor('gemini-live', {
    credential: async () => {
      throw new Error('error.hostCredentials');
    },
  });
  start('live');
  assert.deepEqual(sessionAudio.names(), ['beginLive', 'beginPcmPlayback'], 'this engine sends its sound as pcm');
  assert.equal(runner.canMuteMicrophone(), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(states(), ['connecting', 'failed']);
  assert.equal(runner.state(), 'failed', 'the reason stays readable after the end');
  assert.equal(runner.isActive(), false);
  assert.equal(seen.signals[0].aborted, true, 'the host is told the request is no longer needed');
  assert.equal(seen.records.length, 1);
  assert.deepEqual(seen.records[0].notes, ['error.hostCredentials']);
  assert.equal(seen.events.filter(({ event }) => event.type === 'state' && event.state === 'closed').length, 0);
  start('live');
  assert.equal(runner.isActive(), true);
  runner.stop({ immediate: true });
});

test('an engine that sends its sound as a stream does not start the pcm player on the live api', () => {
  const { sessionAudio, runner, start } = runnerFor('openai-realtime', { credential: () => new Promise(() => {}) });
  start('live');
  assert.deepEqual(sessionAudio.names(), ['beginLive']);
  runner.stop();
  assert.equal(runner.isActive(), false);
});
