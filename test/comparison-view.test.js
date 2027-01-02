import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addProfile, addTurn, joinRun, newComparison, recordResult, startRun } from '../src/lib/comparison.js';
import { laneOf } from '../src/lib/comparison-view.js';

const PROFILE = { id: 'quick', name: 'Quick', settings: {} };
const QUESTION = { id: 'turn', kind: 'voice', text: 'Are you open?', clipId: 'clip', clipMs: 900 };
const ANSWER = { status: 'done', text: 'Yes.', heard: '', delayMs: 800, sentAs: 'voice', isFresh: false, error: '' };

function heardAs(heard, sentAs = 'voice') {
  let comparison = addTurn(addProfile(newComparison({ id: 'one', name: 'One', at: 1 }), PROFILE), QUESTION);
  comparison = startRun(comparison, { id: 'run', at: '2026-12-31T00:00:00.000Z', connectionMode: 'live' });
  comparison = joinRun(comparison, 'run', { turn: QUESTION, profiles: [PROFILE] });
  comparison = recordResult(comparison, 'run', { turnId: 'turn', profileId: 'quick', result: { ...ANSWER, heard, sentAs } });
  return laneOf(comparison.runs[0], PROFILE);
}

test('what a model heard is shown only when its words differ from the question', () => {
  const shownFor = (...heard) => heardAs(...heard).exchanges[0].heard;
  assert.equal(shownFor('are you open'), '', 'punctuation, spaces and case do not count');
  assert.equal(shownFor('Are you OpenAI?'), 'Are you OpenAI?');
  assert.equal(shownFor(''), '');
  assert.equal(shownFor('Are you OpenAI?', 'typed'), '', 'nothing was heard of a question sent as text');
});
