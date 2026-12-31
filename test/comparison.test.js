import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeComparisons } from '../src/lib/comparison-merge.js';
import {
  addProfile,
  addTurn,
  averageDelays,
  clipIdsOf,
  compactSettings,
  copyComparison,
  hasAnswered,
  hasSameSettings,
  joinRun,
  newComparison,
  readComparison,
  recordCost,
  recordResult,
  removeProfile,
  removeTurn,
  replaceProfile,
  resultOf,
  startRun,
} from '../src/lib/comparison.js';

const SETTINGS = {
  platformId: 'google',
  adapterId: 'gemini-live',
  model: 'gemini-4-live',
  common: { instructions: 'Be brief.' },
  engines: { 'gemini-live': { model: 'gemini-4-live', voice: 'Kore' }, 'openai-live': { model: 'gpt-live-1.2' } },
  settings: { voice: 'Kore' },
  microphone: { echoCancellation: true },
};
const QUICK = { id: 'quick', name: 'Quick', settings: compactSettings(SETTINGS) };
const CALM = { id: 'calm', name: 'Calm', settings: compactSettings({ ...SETTINGS, common: { instructions: 'Be calm.' } }) };
const TYPED = { id: 'turn-1', kind: 'typed', text: 'Hello', clipId: null, clipMs: null };
const SPOKEN = { id: 'turn-2', kind: 'voice', text: 'How are you?', clipId: 'clip-1', clipMs: 1400 };
const DONE = { status: 'done', text: 'Hi', heard: '', delayMs: 800, sentAs: 'typed', isFresh: false, error: '' };

function comparisonWithRun() {
  let comparison = newComparison({ id: 'test', name: 'Greeting', at: 1000 });
  for (const profile of [QUICK, CALM]) comparison = addProfile(comparison, profile);
  for (const turn of [TYPED, SPOKEN]) comparison = addTurn(comparison, turn);
  comparison = startRun(comparison, { id: 'run-1', at: '2026-12-31T00:00:00.000Z', connectionMode: 'live' });
  for (const turn of [TYPED, SPOKEN]) comparison = joinRun(comparison, 'run-1', { turn, profiles: [QUICK, CALM] });
  return comparison;
}

test('a profile keeps only its own engine, without microphone settings', () => {
  assert.deepEqual(QUICK.settings, {
    platformId: 'google',
    adapterId: 'gemini-live',
    model: 'gemini-4-live',
    common: { instructions: 'Be brief.' },
    engines: { 'gemini-live': { model: 'gemini-4-live', voice: 'Kore' } },
  });
});

test('the same model and settings are recognized in any key order, and one changed value is not the same', () => {
  const reordered = { ...SETTINGS, engines: { 'gemini-live': { voice: 'Kore', model: 'gemini-4-live' } } };
  assert.ok(hasSameSettings(SETTINGS, reordered));
  assert.ok(!hasSameSettings(QUICK.settings, CALM.settings));
});

test('a run keeps the profiles and questions it was made with when the test changes later', () => {
  let comparison = recordResult(comparisonWithRun(), 'run-1', { turnId: 'turn-1', profileId: 'quick', result: DONE });
  comparison = removeTurn(removeProfile(comparison, 'quick'), 'turn-1');
  comparison = replaceProfile(comparison, 'calm', { ...CALM, id: 'calm-2', name: 'Calmer' });
  assert.deepEqual(
    comparison.profiles.map((profile) => profile.id),
    ['calm-2'],
  );
  const [run] = comparison.runs;
  assert.deepEqual(
    run.profiles.map((profile) => profile.name),
    ['Quick', 'Calm'],
  );
  assert.equal(resultOf(run, 'turn-1', 'quick').text, 'Hi');
  assert.deepEqual(clipIdsOf(comparison), ['clip-1']);
});

test('average delays keep typed and spoken questions apart and leave out answers without a delay', () => {
  let comparison = comparisonWithRun();
  comparison = recordResult(comparison, 'run-1', { turnId: 'turn-1', profileId: 'quick', result: DONE });
  comparison = recordResult(comparison, 'run-1', { turnId: 'turn-2', profileId: 'quick', result: { ...DONE, sentAs: 'voice', delayMs: 1500 } });
  comparison = recordResult(comparison, 'run-1', { turnId: 'turn-1', profileId: 'calm', result: { ...DONE, status: 'skipped' } });
  comparison = recordResult(comparison, 'run-1', { turnId: 'turn-2', profileId: 'calm', result: { ...DONE, delayMs: null } });
  const [run] = comparison.runs;
  assert.deepEqual(averageDelays(run, 'quick'), { typed: 800, voice: 1500 });
  assert.deepEqual(averageDelays(run, 'calm'), { typed: null, voice: null });
  assert.deepEqual(averageDelays(null, 'quick'), { typed: null, voice: null });
  assert.ok(hasAnswered(run, 'quick'));
  assert.ok(!hasAnswered(run, 'nobody'));
});

test('a copy has the script and profiles under new ids, its own clips and no runs', () => {
  let count = 0;
  const original = comparisonWithRun();
  const { copy, clipIds } = copyComparison(original, { id: 'copy', name: 'Greeting 2', at: 2000, newId: () => `new-${(count += 1)}` });
  assert.deepEqual(copy.runs, []);
  assert.deepEqual(
    copy.turns.map((turn) => turn.text),
    ['Hello', 'How are you?'],
  );
  assert.equal(copy.turns[0].clipId, null);
  assert.equal(copy.turns[1].clipId, clipIds.get('clip-1'));
  const originalIds = [...original.profiles, ...original.turns].map((item) => item.id);
  for (const item of [...copy.profiles, ...copy.turns]) assert.ok(!originalIds.includes(item.id), item.id);
});

test('what was stored is read back as it was, and broken parts are left out', () => {
  let comparison = recordResult(comparisonWithRun(), 'run-1', { turnId: 'turn-1', profileId: 'quick', result: DONE });
  comparison = recordCost(comparison, 'run-1', { profileId: 'quick', cost: { dollars: 0.002, isPartial: true } });
  assert.deepEqual(readComparison(structuredClone(comparison)), comparison);
  assert.equal(readComparison({ id: 'no-name' }), null);
  const broken = readComparison({
    id: 'broken',
    name: 'Broken',
    profiles: [{ id: 'one', name: 'No settings' }],
    turns: [{ id: 'turn', kind: 'smell', text: 'x' }, null],
    runs: [
      { id: 'run', startedAt: 'never' },
      {
        id: 'kept',
        startedAt: '2026-12-31',
        results: { turn: { quick: { status: 'odd' } } },
        costs: { quick: 'free', slow: { dollars: '1', isPartial: false } },
      },
    ],
  });
  assert.deepEqual(broken.profiles, []);
  assert.deepEqual(broken.turns, []);
  assert.equal(broken.runs.length, 1);
  assert.deepEqual(broken.runs[0].results, { turn: {} });
  assert.deepEqual(broken.runs[0].costs, {});
});

test('what two tabs changed is put together, and what one of them removed stays removed', () => {
  const profile = (id, name = id) => ({ id, name, settings: {} });
  const base = { ...newComparison({ id: 'test', name: 'Test', at: 1 }), profiles: [profile('kept'), profile('dropped'), profile('renamed')] };
  const ours = { ...base, profiles: [profile('kept'), profile('renamed', 'Ours'), profile('added here')] };
  const theirs = { ...base, name: 'Prices', profiles: [profile('kept', 'Theirs'), profile('dropped'), profile('renamed'), profile('added there')] };
  const merged = mergeComparisons({ base, ours, theirs });
  assert.equal(merged.name, 'Prices');
  assert.deepEqual(
    merged.profiles.map(({ name }) => name),
    ['Theirs', 'Ours', 'added here', 'added there'],
  );
});
