import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDLE_LIMIT_MS, createComparisonRunner } from '../src/playground/comparison-runner.js';
import { createManualClock } from './helpers/manual-clock.js';

const PROFILES = [{ id: 'fast' }, { id: 'slow' }];
const TURNS = [
  { id: 'first', text: 'One' },
  { id: 'second', text: 'Two' },
];
const turnOfEvents = () => new Promise((resolve) => setImmediate(resolve));

function runnerWith() {
  const clock = createManualClock();
  const seen = { asked: [], results: [], turns: [], ended: [], retired: [], idleEnds: 0 };
  const open = new Map();
  const answers = [];
  const runner = createComparisonRunner({
    clock,
    clipFor: async (turn) => (turn.id === 'second' ? 'clip' : null),
    onTurn: (turn) => seen.turns.push(turn.id),
    onResult: ({ turn, profile, result }) => seen.results.push([turn.id, profile.id, result.status]),
    onChange: () => {},
    onIdleEnd: () => {
      seen.idleEnds += 1;
    },
    createLane: (profile) => {
      open.set(profile.id, 'idle');
      return {
        ask: (question) => {
          seen.asked.push([profile.id, question.text, question.clip]);
          open.set(profile.id, 'answering');
          return new Promise((resolve) => {
            answers.push((status) => {
              open.set(profile.id, 'ready');
              resolve({ status });
            });
          });
        },
        skip: () => answers.pop()('skipped'),
        end: (options) => {
          seen.ended.push([profile.id, options.immediate]);
          open.set(profile.id, 'idle');
        },
        retire: () => {
          seen.retired.push(profile.id);
          open.set(profile.id, 'idle');
        },
        isOpen: () => profile.id === 'slow',
        phase: () => open.get(profile.id),
        answerSoFar: () => 'so far',
      };
    },
  });
  async function answer(status = 'done') {
    answers.pop()(status);
    await turnOfEvents();
  }
  return { runner, seen, clock, answer };
}

test('one model answers at a time, and a turn goes to all of them before the next', async () => {
  const { runner, seen, answer } = runnerWith();
  const running = runner.ask({ turns: TURNS, profiles: PROFILES });
  await turnOfEvents();
  assert.equal(await runner.ask({ turns: TURNS, profiles: PROFILES }), false, 'nothing else starts meanwhile');
  assert.deepEqual(seen.asked, [['fast', 'One', null]]);
  assert.equal(runner.current().position, 0);
  assert.equal(runner.phaseOf('fast'), 'answering');
  assert.equal(runner.phaseOf('slow'), 'idle');
  await answer();
  assert.equal(runner.current().profile.id, 'slow');
  await answer('failed');
  await answer();
  await answer();
  assert.equal(await running, true);
  assert.deepEqual(seen.asked.slice(2), [
    ['fast', 'Two', 'clip'],
    ['slow', 'Two', 'clip'],
  ]);
  assert.deepEqual(seen.results, [
    ['first', 'fast', 'done'],
    ['first', 'slow', 'failed'],
    ['second', 'fast', 'done'],
    ['second', 'slow', 'done'],
  ]);
  assert.deepEqual(seen.turns, ['first', 'second']);
  assert.equal(runner.isBusy(), false);
});

test('a skip goes on to the next model, and a stop ends the whole run', async () => {
  const { runner, seen } = runnerWith();
  const running = runner.ask({ turns: TURNS, profiles: PROFILES });
  await turnOfEvents();
  runner.skip();
  await turnOfEvents();
  assert.equal(runner.current().profile.id, 'slow');
  runner.stop();
  await running;
  assert.deepEqual(seen.results, [
    ['first', 'fast', 'skipped'],
    ['first', 'slow', 'skipped'],
  ]);
  assert.equal(runner.isConnected(), true, 'a stopped run keeps its connections for the next question');
});

test('connections nobody uses end by themselves, and leaving ends them without a timer left behind', async () => {
  const { runner, seen, clock, answer } = runnerWith();
  runner.ask({ turns: TURNS.slice(0, 1), profiles: PROFILES });
  await turnOfEvents();
  await answer();
  await answer();
  clock.advance(IDLE_LIMIT_MS - 1);
  assert.equal(seen.idleEnds, 0);
  clock.advance(1);
  assert.equal(seen.idleEnds, 1);
  assert.deepEqual(seen.ended, [
    ['fast', false],
    ['slow', false],
  ]);
  runner.ask({ turns: TURNS.slice(0, 1), profiles: PROFILES });
  await turnOfEvents();
  runner.stop();
  runner.endLanes({ immediate: true });
  await turnOfEvents();
  assert.equal(clock.pendingCount(), 0);
  assert.equal(runner.isBusy(), false);
});

test('replaced lanes say goodbye by themselves, and leaving still cuts the ones that have not finished', async () => {
  const { runner, seen, clock, answer } = runnerWith();
  runner.ask({ turns: TURNS.slice(0, 1), profiles: PROFILES });
  await turnOfEvents();
  await answer();
  await answer();
  runner.retireLanes();
  assert.deepEqual([seen.retired, seen.ended, runner.isConnected()], [['fast', 'slow'], [], false]);
  assert.equal(clock.pendingCount(), 0);
  runner.endLanes({ immediate: true });
  assert.deepEqual(seen.ended, [['slow', true]]);
});

test('a stop notes the models of the turn that were not asked, and none of the turns after it', async () => {
  const { runner, seen } = runnerWith();
  const running = runner.ask({ turns: TURNS, profiles: PROFILES });
  await turnOfEvents();
  runner.stop();
  await running;
  assert.deepEqual(seen.asked, [['fast', 'One', null]]);
  assert.deepEqual(seen.results, [
    ['first', 'fast', 'skipped'],
    ['first', 'slow', 'skipped'],
  ]);
  assert.deepEqual(seen.turns, ['first']);
});
