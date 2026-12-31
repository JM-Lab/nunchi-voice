import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geminiLiveAdapter } from '../src/adapters/gemini-live.js';
import { openaiLiveAdapter } from '../src/adapters/openai-live.js';
import { openaiRealtimeAdapter } from '../src/adapters/openai-realtime.js';
import { ANSWER_WORDS } from '../src/i18n/answer-words.js';
import { createAnswerReader } from '../src/lib/answer-meaning.js';
import { createSpokenApproval } from '../src/lib/spoken-approval.js';
import { createManualClock } from './helpers/manual-clock.js';

const CALL = { callId: 'c1', sourceId: 'mcp:shop', toolName: 'cancel', args: { order: '42', reason: 'late' } };
const AGAIN = { ...CALL, callId: 'c2', args: { reason: 'late', order: '42' } };

function setup() {
  const clock = createManualClock();
  const closed = [];
  const notRun = [];
  const spoken = createSpokenApproval({
    clock,
    meaningOf: createAnswerReader(ANSWER_WORDS),
    onClose: (callId, refusal) => {
      closed.push(callId);
      if (refusal) notRun.push(refusal.words);
    },
  });
  const user = (turnId, text) => [
    { type: 'vad.start', turnId },
    { type: 'user.partial', turnId, delta: text },
  ];
  const model = (turnId, text) => [
    { type: 'audio.out.start', turnId },
    { type: 'bot.partial', turnId, delta: text },
    { type: 'audio.out.end', turnId },
  ];
  const hear = (...events) => events.flat().forEach(spoken.hear);
  return { clock, closed, notRun, spoken, user, model, hear };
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

test('an answer without a transcript never runs a tool: the model asks for a clear one, as often as it takes', () => {
  const { spoken, hear, model, clock } = setup();
  const answers = [];
  const third = { ...CALL, callId: 'c3' };
  spoken.ask(CALL);
  hear(model('b1', 'Shall I?'), { type: 'vad.start', turnId: 'u1' });
  spoken.whenAnswered(AGAIN, (answer) => answers.push(answer));
  assert.deepEqual(answers, [], 'late words get a moment first');
  clock.advance(1500);
  assert.deepEqual(answers, [{ decision: 'laterClearly' }]);
  assert.deepEqual([spoken.isOpen('c1'), spoken.isOpen('c2')], [false, true]);
  hear(model('b2', 'Shall I, yes or no?'), { type: 'vad.start', turnId: 'u2' });
  spoken.whenAnswered(third, (answer) => answers.push(answer));
  clock.advance(1500);
  assert.deepEqual(answers, [{ decision: 'laterClearly' }, { decision: 'laterClearly' }]);
  hear(model('b3', 'Yes or no?'), { type: 'user.partial', turnId: 'u3', delta: 'Yes.' });
  assert.deepEqual(spoken.answerTo({ ...CALL, callId: 'c4' }), { decision: 'once', words: 'Yes.' });
});

test('a no closes the question when the model has answered it, and a change of mind is asked about anew', () => {
  const { spoken, hear, user, model, notRun } = setup();
  spoken.ask(CALL);
  hear(model('b1', 'Shall I?'), user('u1', 'No, not now. Thanks.'));
  assert.equal(spoken.isOpen('c1'), true);
  hear({ type: 'audio.out.start', turnId: 'b2' }, { type: 'bot.partial', turnId: 'b2', delta: 'I will not. Anything else?' });
  assert.equal(spoken.isOpen('c1'), true, 'the model may still call the tool in this answer');
  hear({ type: 'audio.out.end', turnId: 'b2' });
  assert.deepEqual([spoken.isOpen('c1'), notRun], [false, ['No, not now. Thanks.']]);
  hear(user('u2', 'Yes, do it after all.'));
  assert.equal(spoken.answerTo(AGAIN), null);
  assert.equal(spoken.isAsked(AGAIN), false);
});

test('a no that is written down after the model has answered still closes the question', () => {
  const { spoken, hear, model, notRun } = setup();
  spoken.ask(CALL);
  hear(model('b1', 'Shall I?'), { type: 'vad.start', turnId: 'u1' }, model('b2', 'All right.'));
  assert.equal(spoken.isOpen('c1'), true);
  hear({ type: 'user.final', turnId: 'u1', text: 'No.' });
  assert.deepEqual(notRun, ['No.']);
});

test('a question stays open while the model asks back, works, or is cut off', () => {
  const { spoken, hear, user, model, clock } = setup();
  spoken.ask(CALL);
  hear(model('b1', 'Shall I?'), user('u1', 'The one near the river.'), model('b2', 'Which palace do you mean?'));
  clock.advance(20_000);
  assert.equal(spoken.isOpen('c1'), true, 'the model asked back');
  hear(user('u2', 'The big one.'), model('b3', 'One moment.'), { type: 'work.start' });
  clock.advance(20_000);
  assert.equal(spoken.isOpen('c1'), true, 'the model is still working');
  hear({ type: 'work.end' }, user('u3', 'No.'));
  hear({ type: 'bot.partial', turnId: 'b4', delta: 'I' }, { type: 'interrupted', turnId: 'b4' }, { type: 'audio.out.end', turnId: 'b4' });
  assert.equal(spoken.isOpen('c1'), true, 'the person talked over the answer');
  hear(user('u4', 'Yes, go ahead.'));
  assert.deepEqual(spoken.answerTo(AGAIN).decision, 'once');
});

test('after other words the person gets a moment to go on before the question closes, and a yes keeps it open', () => {
  const { spoken, hear, user, model, clock, notRun } = setup();
  spoken.ask(CALL);
  hear(model('b1', 'Shall I?'), user('u1', 'Tell me the price.'), model('b2', 'It is ten dollars.'));
  clock.advance(5000);
  hear(user('u2', 'Hmm.'), model('b3', 'Take your time.'));
  clock.advance(7999);
  assert.equal(spoken.isOpen('c1'), true);
  clock.advance(1);
  assert.deepEqual([spoken.isOpen('c1'), notRun], [false, ['Tell me the price. Hmm.']]);
  spoken.ask(CALL);
  hear(model('b4', 'Shall I?'), user('u3', 'Yes.'), model('b5', 'I will do that.'));
  clock.advance(20_000);
  assert.equal(spoken.answerTo(AGAIN).decision, 'once', 'some engines speak first and call later');
});

test('a call right after a no is declined, also when the words of the no come late', () => {
  const { spoken, hear, model, clock } = setup();
  spoken.ask(CALL);
  hear(model('b1', 'Shall I?'), { type: 'user.final', turnId: 'u1', text: 'No, not now, thanks.' });
  assert.deepEqual(spoken.answerTo(AGAIN), { decision: 'deny', words: 'No, not now, thanks.' });
  const answers = [];
  spoken.ask(CALL);
  hear(model('b2', 'Shall I?'), { type: 'vad.start', turnId: 'u2' });
  spoken.whenAnswered(AGAIN, (answer) => answers.push(answer));
  hear({ type: 'user.partial', turnId: 'u2', delta: 'No' });
  assert.deepEqual(answers, [], 'it may go on as "no problem, go ahead"');
  clock.advance(1500);
  assert.deepEqual(answers, [{ decision: 'deny', words: 'No' }]);
});

test('a tool only a button allows is closed by a spoken no, and by nothing else that is said', () => {
  const { spoken, hear, user, model, clock } = setup();
  spoken.ask(CALL, { isButtonOnly: true });
  hear(model('b1', 'Press the button.'), user('u1', 'Yes, all right.'), model('b2', 'Go ahead.'));
  assert.equal(spoken.answerTo(AGAIN), null);
  hear(user('u2', 'Where is it?'), model('b3', 'On the card.'));
  clock.advance(20_000);
  assert.equal(spoken.isOpen('c1'), true);
  hear(user('u3', 'No, leave it.'), model('b4', 'All right.'));
  assert.equal(spoken.isOpen('c1'), false);
});

test('a call that was taken back leaves the question open for the next one', () => {
  const { spoken, hear, model } = setup();
  spoken.ask(CALL);
  hear(model('b1', 'Shall I?'), { type: 'vad.start', turnId: 'u1' });
  spoken.whenAnswered(AGAIN, () => assert.fail('the call was taken back'));
  spoken.stopWaiting(AGAIN);
  hear({ type: 'user.final', turnId: 'u1', text: 'Yes.' });
  assert.equal(spoken.answerTo({ ...CALL, callId: 'c3' }).decision, 'once');
});

const REFUSALS = [
  {
    adapter: geminiLiveAdapter,
    ask: [{ serverContent: { outputTranscription: { text: 'Shall I?' } } }, { serverContent: { turnComplete: true } }],
    refuse: [
      { serverContent: { inputTranscription: { text: 'No, thanks.' } } },
      { serverContent: { outputTranscription: { text: 'I will not.' } } },
      { serverContent: { turnComplete: true } },
    ],
  },
  {
    adapter: openaiRealtimeAdapter,
    ask: [
      { type: 'response.output_audio_transcript.delta', response_id: 'r1', delta: 'Shall I?' },
      { type: 'output_audio_buffer.started', response_id: 'r1' },
      { type: 'output_audio_buffer.stopped', response_id: 'r1' },
    ],
    refuse: [
      { type: 'input_audio_buffer.speech_started', item_id: 'i1' },
      { type: 'conversation.item.input_audio_transcription.completed', item_id: 'i1', transcript: 'No, thanks.' },
      { type: 'response.output_audio_transcript.delta', response_id: 'r2', delta: 'I will not.' },
      { type: 'output_audio_buffer.started', response_id: 'r2' },
      { type: 'output_audio_buffer.stopped', response_id: 'r2' },
    ],
  },
  {
    adapter: openaiLiveAdapter,
    ask: [{ type: 'session.output_transcript.delta', delta: 'Shall I?', start_ms: 1000, end_ms: 1500 }],
    refuse: [
      { type: 'session.output_transcript.delta', delta: 'I will', start_ms: 5000, end_ms: 5200 },
      { type: 'session.input_transcript.delta', delta: 'No, thanks.', start_ms: 3000, end_ms: 3500 },
      { type: 'session.output_transcript.delta', delta: ' not.', start_ms: 5200, end_ms: 5400 },
    ],
  },
];

test('a spoken no closes the question on every engine, in the order its server sends things', () => {
  for (const { adapter, ask, refuse } of REFUSALS) {
    const { spoken, hear, notRun } = setup();
    const state = adapter.createState();
    let at = 0;
    const receive = (messages) => {
      for (const message of messages) hear(adapter.normalize(message, state, at));
      at += 2000;
      hear(adapter.tick?.(state, at) ?? []);
    };
    spoken.ask(CALL);
    receive(ask);
    assert.equal(spoken.isOpen('c1'), true, adapter.id);
    receive(refuse);
    assert.deepEqual([spoken.isOpen('c1'), notRun], [false, ['No, thanks.']], adapter.id);
  }
});

test('gpt-live may say something first and call the tool seconds after a yes', () => {
  const { spoken, hear, clock } = setup();
  const state = openaiLiveAdapter.createState();
  const receive = (message, at) => hear(openaiLiveAdapter.normalize(message, state, at));
  const delegated = (event) => ({ type: 'response.event', delegation_id: 'd1', event });
  spoken.ask(CALL);
  receive({ type: 'session.output_transcript.delta', delta: 'Shall I?', start_ms: 1000, end_ms: 1500 }, 1500);
  hear(openaiLiveAdapter.tick(state, 3500));
  receive({ type: 'session.input_transcript.delta', delta: 'Yes, please.', start_ms: 3000, end_ms: 3500 }, 4000);
  receive({ type: 'session.output_transcript.delta', delta: 'Let me do that.', start_ms: 5000, end_ms: 5200 }, 5200);
  hear(openaiLiveAdapter.tick(state, 7000));
  receive(delegated({ type: 'response.created', response: { id: 'r1' } }), 7100);
  clock.advance(12_000);
  receive(delegated({ type: 'response.completed', response: { id: 'r1' } }), 19_000);
  assert.deepEqual(spoken.answerTo(AGAIN), { decision: 'once', words: 'Yes, please.' });
});
