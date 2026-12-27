import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSpokenApproval } from '../src/lib/spoken-approval.js';
import { createManualClock } from './helpers/manual-clock.js';

const CALL = { callId: 'c1', sourceId: 'mcp:shop', toolName: 'cancel', args: { order: '42', reason: 'late' } };
const AGAIN = { ...CALL, callId: 'c2', args: { reason: 'late', order: '42' } };

function setup() {
  const clock = createManualClock();
  const closed = [];
  const spoken = createSpokenApproval({ clock, onClose: (callId) => closed.push(callId) });
  const user = (turnId, text) => [
    { type: 'vad.start', turnId },
    { type: 'user.partial', turnId, delta: text },
  ];
  const hear = (...events) => events.flat().forEach(spoken.hear);
  return { clock, closed, spoken, user, hear };
}

test('a yes counts when the model asked first and the user spoke after it, for the same values in any order', () => {
  const { spoken, hear, user, closed } = setup();
  hear(user('u1', 'Cancel order 42.'));
  spoken.ask(CALL);
  assert.equal(spoken.answerTo(AGAIN), null, 'calling again at once is not an answer');
  hear({ type: 'bot.partial', turnId: 'b1', delta: 'Shall I?' }, user('u2', 'Yes, please.'));
  assert.equal(spoken.answerTo({ ...AGAIN, args: { order: '43', reason: 'late' } }), null, 'other values need a question of their own');
  assert.deepEqual(spoken.answerTo(AGAIN), { decision: 'once', words: 'Yes, please.' });
  assert.equal(spoken.answerTo(AGAIN), null, 'one yes runs the tool once');
  assert.deepEqual(closed, ['c1']);
});

test('words of the request that arrive late are not taken for the answer', () => {
  const { spoken, hear, user } = setup();
  hear({ type: 'vad.start', turnId: 'u1' });
  spoken.ask(CALL);
  hear(
    { type: 'user.partial', turnId: 'u1', delta: 'Cancel' },
    { type: 'audio.out.start', turnId: 'b1' },
    { type: 'user.final', turnId: 'u1', text: 'Cancel order 42.' },
  );
  assert.equal(spoken.answerTo(AGAIN), null);
  const early = setup();
  early.spoken.ask(CALL);
  early.hear(user('u1', 'Cancel it.'));
  assert.equal(early.spoken.answerTo(AGAIN), null, 'the model had not asked yet');
});

test('a call that comes before the words of the answer waits for them, and one with no answer does not', () => {
  const { spoken, hear } = setup();
  const answers = [];
  spoken.ask(CALL);
  assert.equal(
    spoken.whenAnswered(AGAIN, (answer) => answers.push(answer)),
    false,
  );
  hear({ type: 'audio.out.start', turnId: 'b1' }, { type: 'vad.start', turnId: 'u1' });
  assert.equal(spoken.answerTo(AGAIN), null);
  assert.equal(
    spoken.whenAnswered(AGAIN, (answer) => answers.push(answer)),
    true,
  );
  hear({ type: 'user.partial', turnId: 'u1', delta: 'Yes' });
  assert.deepEqual(answers, [{ decision: 'once', words: 'Yes' }]);
});

test('a question closes after a minute without an answer, and an answer gives it one more', () => {
  const { spoken, hear, user, clock, closed } = setup();
  spoken.ask(CALL);
  clock.advance(59_000);
  hear({ type: 'audio.out.start', turnId: 'b1' }, user('u1', 'Which order?'));
  clock.advance(59_000);
  hear(user('u2', 'Yes.'));
  assert.equal(spoken.isOpen('c1'), true);
  clock.advance(1000);
  assert.deepEqual([spoken.isOpen('c1'), closed], [false, ['c1']], 'further talk does not keep an old question alive');
  assert.equal(spoken.answerTo(AGAIN), null);
});

test('a button answers the question too', () => {
  const { spoken } = setup();
  spoken.ask(CALL);
  assert.equal(spoken.decide('c1', 'session'), true);
  assert.equal(spoken.isOpen('c1'), false);
  assert.deepEqual(spoken.answerTo(AGAIN), { decision: 'session' });
  spoken.ask(CALL);
  assert.equal(spoken.decide('c1', 'deny'), true);
  assert.equal(spoken.isAsked(AGAIN), false);
});

test('a short answer that never gets a transcript counts when the server heard a voice, but a guess does not', () => {
  const listen = (inferred) => {
    const { spoken, hear, clock } = setup();
    const answers = [];
    spoken.ask(CALL);
    hear({ type: 'audio.out.start', turnId: 'b1' }, { type: 'vad.start', turnId: 'u1', inferred });
    spoken.whenAnswered(AGAIN, (answer) => answers.push(answer));
    assert.deepEqual(answers, [], 'late words get a moment first');
    clock.advance(1500);
    return answers;
  };
  assert.deepEqual(listen(false), [{ decision: 'once', words: '' }]);
  assert.deepEqual(listen(true), []);
});
