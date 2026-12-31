import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAnswerTracker } from '../src/lib/answer-tracker.js';

const POLL_MS = 20;
const say = (turnId, delta) => ({ type: 'bot.partial', turnId, delta });
const finish = (turnId, text) => ({ type: 'bot.final', turnId, text });

function answered({ soundFrom, soundTo, finalAt = null, askedAt = 0 }) {
  const tracker = createAnswerTracker({ startedAt: 0 });
  tracker.endQuestion(askedAt);
  for (let at = askedAt; at < 60_000; at += POLL_MS) {
    if (at === soundFrom) tracker.hearEvent(say('one', 'Yes.'), at);
    if (at === finalAt) tracker.hearEvent(finish('one'), at);
    tracker.hearLevel({ isAudible: at >= soundFrom && at < soundTo, at, gapMs: POLL_MS });
    const outcome = tracker.outcome(at);
    if (outcome) return { outcome, at, ...tracker.answer() };
  }
  return null;
}

test('the delay runs from the end of the question to the first sound, and the answer ends when the sound does', () => {
  const result = answered({ askedAt: 1000, soundFrom: 1600, soundTo: 4000, finalAt: 2400 });
  assert.equal(result.outcome, 'done');
  assert.equal(result.delayMs, 600);
  assert.equal(result.text, 'Yes.');
  assert.ok(result.at >= 5100 && result.at <= 5300, `${result.at}`);
});

test('an engine that never says it is done ends after a longer silence', () => {
  const result = answered({ soundFrom: 600, soundTo: 2000 });
  assert.equal(result.outcome, 'done');
  assert.ok(result.at >= 9900 && result.at <= 10_100, `${result.at}`);
});

test('a written answer without any sound still counts, without a delay', () => {
  const tracker = createAnswerTracker({ startedAt: 0 });
  tracker.endQuestion(0);
  tracker.hearEvent(finish('one', 'In writing.'), 500);
  assert.equal(tracker.outcome(3000), null);
  assert.equal(tracker.outcome(3600), 'done');
  assert.deepEqual(tracker.answer(), { text: 'In writing.', heard: '', delayMs: null });
});

test('no answer is given up on, later while the model says it is working', () => {
  const quiet = createAnswerTracker({ startedAt: 0 });
  assert.equal(quiet.outcome(60_000), null, 'the question is still being played');
  quiet.endQuestion(60_000);
  assert.equal(quiet.outcome(89_000), null);
  assert.equal(quiet.outcome(90_000), 'silent');
  const working = createAnswerTracker({ startedAt: 0 });
  working.endQuestion(0);
  working.hearEvent({ type: 'work.start' }, 1000);
  assert.equal(working.outcome(60_000), null);
  assert.equal(working.outcome(91_000), 'silent');
});

test('a delay is not measured when the page was asleep around the first sound', () => {
  const tracker = createAnswerTracker({ startedAt: 0 });
  tracker.endQuestion(0);
  tracker.hearLevel({ isAudible: true, at: 1000, gapMs: 1000 });
  assert.equal(tracker.answer().delayMs, null);
});

test('several parts of one answer are joined, and what the engine heard is kept apart from typed words', () => {
  const tracker = createAnswerTracker({ startedAt: 0 });
  tracker.hearEvent({ type: 'user.partial', turnId: 'said', delta: 'How mu' }, 10);
  tracker.hearEvent({ type: 'user.final', turnId: 'said', text: 'How much?' }, 20);
  tracker.hearEvent({ type: 'user.final', turnId: 'typed-1', text: 'typed', typed: true }, 20);
  tracker.endQuestion(20);
  tracker.hearEvent(say('one', 'Let me see. '), 30);
  tracker.hearEvent(finish('one'), 40);
  tracker.hearEvent(say('two', 'Five'), 50);
  tracker.hearEvent(say('two', ' dollars.'), 60);
  tracker.hearLevel({ isAudible: true, at: 60, gapMs: 20 });
  assert.equal(tracker.outcome(2000), null, 'the second part is still open');
  assert.equal(tracker.answer().text, 'Let me see. Five dollars.');
  assert.equal(tracker.answer().heard, 'How much?');
});

test('an answer cut off before the recorded question ended is not taken for the answer', () => {
  const tracker = createAnswerTracker({ startedAt: 0 });
  tracker.hearEvent(say('early', 'Hi, how'), 1000);
  tracker.hearLevel({ isAudible: true, at: 1100, gapMs: POLL_MS });
  tracker.hearEvent({ type: 'interrupted', turnId: 'early' }, 1300);
  tracker.hearEvent(finish('early'), 1300);
  tracker.endQuestion(6000);
  assert.equal(tracker.outcome(7500), null);
  tracker.hearEvent(say('real', 'At nine.'), 7600);
  tracker.hearLevel({ isAudible: true, at: 7700, gapMs: POLL_MS });
  tracker.hearEvent(finish('real'), 7800);
  assert.equal(tracker.answer().delayMs, 1700);
  assert.equal(tracker.outcome(8000), null);
  assert.equal(tracker.outcome(9000), 'done');
});

test('an answer cut off just after the question ended waits for the one that follows, without a delay', () => {
  const tracker = createAnswerTracker({ startedAt: 0 });
  tracker.hearEvent(say('early', 'Hi, how'), 5500);
  tracker.hearLevel({ isAudible: true, at: 5900, gapMs: POLL_MS });
  tracker.endQuestion(6000);
  tracker.hearEvent({ type: 'interrupted', turnId: 'early' }, 6200);
  tracker.hearEvent(finish('early'), 6200);
  assert.equal(tracker.outcome(7600), null);
  tracker.hearEvent(finish('real', 'At nine.'), 7700);
  tracker.hearLevel({ isAudible: true, at: 7800, gapMs: POLL_MS });
  assert.equal(tracker.outcome(9100), 'done');
  assert.equal(tracker.answer().delayMs, null);
});

test('what the model says after its background work belongs to the answer', () => {
  const tracker = createAnswerTracker({ startedAt: 0 });
  tracker.endQuestion(0);
  tracker.hearEvent(finish('filler', 'Let me check that.'), 600);
  tracker.hearLevel({ isAudible: true, at: 800, gapMs: POLL_MS });
  tracker.hearEvent({ type: 'work.start' }, 900);
  tracker.hearEvent({ type: 'work.end' }, 8000);
  assert.equal(tracker.outcome(8020), null);
  tracker.hearEvent(finish('result', 'It is open.'), 8700);
  tracker.hearLevel({ isAudible: true, at: 8900, gapMs: POLL_MS });
  assert.equal(tracker.outcome(9500), null);
  assert.equal(tracker.outcome(10_200), 'done');
  assert.equal(tracker.answer().text, 'Let me check that. It is open.');
});

test('a problem before any answer is not waited out for long, and one beside an answer changes nothing', () => {
  const refused = createAnswerTracker({ startedAt: 0 });
  refused.endQuestion(0);
  refused.hearEvent({ type: 'error', message: 'quota' }, 500);
  assert.equal(refused.outcome(5400), null);
  assert.equal(refused.outcome(5500), 'silent');
  const answeredAnyway = createAnswerTracker({ startedAt: 0 });
  answeredAnyway.endQuestion(0);
  answeredAnyway.hearEvent({ type: 'error', message: 'transcription' }, 500);
  answeredAnyway.hearEvent(say('one', 'Yes.'), 900);
  assert.equal(answeredAnyway.outcome(7000), null);
});
