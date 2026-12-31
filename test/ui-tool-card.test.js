import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { createConversationPanel } from '../src/ui/conversation-panel.js';
import { findByText, installFakeDom, texts } from './helpers/fake-dom.js';

const dom = installFakeDom();
const translate = createTranslator('en');
const SUMMARY = { latencyByTurn: {} };
const CALL = { type: 'tool.call', callId: 'c1', name: 'files__read', args: { path: 'a.txt' }, origin: 'model' };

function setup({ onToolTrace = () => {} } = {}) {
  const decisions = [];
  const opened = [];
  const container = dom.container('section');
  const panel = createConversationPanel(container, {
    translate,
    onSendText: () => true,
    onToolDecision: (...decision) => decisions.push(decision),
    onToolOpen: (callId) => opened.push(callId),
    onToolTrace,
  });
  const cards = () => container.querySelectorAll('.tool-card');
  const state = (index = 0) => cards()[index].dataset.state;
  return { container, panel, decisions, opened, cards, state };
}

test('a call shows as a card with its arguments, then its result and the time it took', () => {
  const { container, panel, cards, state } = setup();
  panel.setIdleHint('Listening.');
  panel.handle(CALL, SUMMARY);
  assert.equal(container.querySelector('.empty'), null);
  assert.equal(state(), 'running');
  assert.deepEqual(texts(cards()[0], '.tool-name'), ['files__read']);
  assert.match(cards()[0].querySelector('.tool-text').textContent, /"path": "a.txt"/);
  panel.handle({ type: 'tool.result', callId: 'c1', output: '<b>hello</b>', isError: false, state: 'done', durationMs: 420 }, SUMMARY);
  assert.equal(state(), 'done');
  assert.deepEqual(texts(cards()[0], '.tag'), ['done 0.42s']);
  assert.equal(cards()[0].querySelectorAll('.tool-text')[1].textContent, '<b>hello</b>', 'a result is shown as text');
});

test('a call that needs a yes shows three answers, and they go away once it is settled', () => {
  const { panel, decisions, cards, state } = setup();
  panel.handle(CALL, SUMMARY);
  const decisionRow = () => cards()[0].querySelector('.tool-decision');
  assert.equal(decisionRow().hidden, true);
  panel.showToolCall({ callId: 'c1', state: 'waiting', waitingFor: 'approval', sourceLabel: 'Files' });
  assert.equal(decisionRow().hidden, false);
  assert.equal(cards()[0].querySelector('.tool-values').children[0].hidden, false, 'the arguments are in view while a person decides');
  assert.deepEqual(texts(cards()[0], '.tool-source'), ['Files']);
  findByText(decisionRow(), 'button', 'Allow for this session').dispatch('click');
  assert.deepEqual(decisions, [['c1', 'session']]);
  panel.showToolCall({ callId: 'c1', state: 'declined', output: 'The user declined this tool call.' });
  panel.handle({ type: 'tool.result', callId: 'c1', output: 'The user declined this tool call.', isError: true, state: 'failed', durationMs: 0 }, SUMMARY);
  assert.equal(state(), 'declined', 'the reason stays clearer than "failed"');
  assert.equal(decisionRow().hidden, true);
});

test('a cancelled call, and one left open when the session ends, both say cancelled', () => {
  const { panel, state } = setup();
  panel.handle(CALL, SUMMARY);
  panel.handle({ ...CALL, callId: 'c2' }, SUMMARY);
  panel.handle({ type: 'tool.cancel', callIds: ['c1'] }, SUMMARY);
  assert.deepEqual([state(0), state(1)], ['cancelled', 'running']);
  panel.handle({ type: 'state', state: 'closed' }, SUMMARY);
  assert.equal(state(1), 'cancelled');
});

test('arguments that were not json are shown as they came', () => {
  const { panel, cards } = setup();
  panel.handle({ ...CALL, args: {}, argsText: '{"path":' }, SUMMARY);
  assert.equal(cards()[0].querySelector('.tool-text').textContent, '{"path":');
});

test('a stored session shows its tool calls between the turns', () => {
  const { container, panel, state } = setup();
  panel.showRecord({
    heading: 'Yesterday',
    notes: [],
    turns: [
      { role: 'user', text: 'Read it' },
      {
        role: 'tool',
        text: '',
        name: 'files__read',
        args: '{"path":"a.txt"}',
        output: 'hello',
        isError: false,
        durationMs: 80,
        approval: { by: 'voice', decision: 'once', words: 'Yes, read it.' },
      },
      { role: 'tool', text: '', name: 'files__list', args: '{}', approval: { by: 'button', decision: 'deny' } },
      { role: 'bot', text: 'It says hello.' },
    ],
  });
  assert.deepEqual([state(0), state(1)], ['done', 'cancelled']);
  assert.deepEqual(
    container.querySelectorAll('.tool-note').map((note) => note.textContent),
    ['Allowed when you said "Yes, read it."', 'Not run. Declined with the button'],
  );
  assert.equal(container.querySelectorAll('.bubble').length, 2);
});

test('a cancelled answer that never said a word leaves no empty bubble', () => {
  const { container, panel } = setup();
  panel.handle({ type: 'bot.final', turnId: 'r1', text: null, cancelled: true }, SUMMARY);
  assert.equal(container.querySelectorAll('.bubble').length, 0);
});

test('a json answer is laid out, and other text stays as the tool wrote it', () => {
  const { panel, cards } = setup();
  const shownResult = () => cards().at(-1).querySelectorAll('.tool-text')[1].textContent;
  for (const [callId, output, shown] of [
    ['c1', '{"day":"Friday"}', '{\n  "day": "Friday"\n}'],
    ['c2', '007', '007'],
    ['c3', 'null', 'null'],
  ]) {
    panel.handle({ ...CALL, callId }, SUMMARY);
    panel.handle({ type: 'tool.result', callId, output, isError: false, state: 'done', durationMs: 1 }, SUMMARY);
    assert.equal(shownResult(), shown);
  }
});

test('only a tool of a server has a way into the server window and an exchange, drawn once it is opened', async () => {
  const drawn = [];
  const { panel, cards, opened } = setup({ onToolTrace: async (container, trace) => drawn.push(trace) });
  panel.handle(CALL, SUMMARY);
  const openButton = cards()[0].querySelector('.tool-open');
  const wire = cards()[0].querySelector('.tool-trace');
  assert.deepEqual([openButton.hidden, wire.hidden], [true, true]);
  const trace = { events: [] };
  panel.showToolCall({ callId: 'c1', state: 'done', output: 'hello', trace, isServerTool: true });
  assert.deepEqual([openButton.hidden, wire.hidden, Boolean(wire.open), drawn.length], [false, false, false, 0]);
  wire.open = true;
  wire.dispatch('toggle');
  wire.dispatch('toggle');
  assert.deepEqual(drawn, [trace]);
  openButton.dispatch('click');
  assert.deepEqual(opened, ['c1']);
});

test('the exchange opens by itself when the tool never answered, not when the tool said why it failed', () => {
  const { panel, cards } = setup();
  const isOpen = (index) => Boolean(cards()[index].querySelector('.tool-trace').open);
  panel.handle(CALL, SUMMARY);
  panel.handle({ ...CALL, callId: 'c2' }, SUMMARY);
  panel.showToolCall({ callId: 'c1', state: 'failed', reason: 'toolError', trace: { events: [] }, output: 'Closed.' });
  panel.showToolCall({ callId: 'c2', state: 'failed', reason: 'timedOut', trace: { events: [] }, output: 'No answer.' });
  assert.deepEqual([isOpen(0), isOpen(1)], [false, true]);
});

test('a call asked about in the conversation says how to answer, keeps its buttons, and the next one says which words allowed it', () => {
  const { panel, cards, state } = setup();
  const note = (index) => cards()[index].querySelector('.tool-note');
  const buttons = (index) => cards()[index].querySelector('.tool-decision');
  panel.handle(CALL, SUMMARY);
  panel.showToolCall({ callId: 'c1', state: 'asked', isQuestionOpen: true, answerHint: 'voice' });
  panel.handle({ type: 'tool.result', callId: 'c1', output: 'Ask the user.', isError: false, state: 'asked', durationMs: 0 }, SUMMARY);
  assert.deepEqual([state(0), note(0).textContent, buttons(0).hidden], ['asked', 'You can answer by voice.', false]);
  panel.showToolCall({ callId: 'c1', state: 'asked', isQuestionOpen: false, answerHint: 'voice' });
  assert.deepEqual([buttons(0).hidden, note(0).hidden], [true, true]);
  panel.handle({ ...CALL, callId: 'c2' }, SUMMARY);
  panel.showToolCall({ callId: 'c2', state: 'done', approval: { by: 'voice', decision: 'once', words: 'Yes.' } });
  assert.equal(note(1).textContent, 'Allowed when you said "Yes."');
  panel.showToolCall({ callId: 'c2', state: 'done', approval: { by: 'button', decision: 'once' } });
  assert.equal(note(1).textContent, 'Allowed with the button');
  panel.handle({ ...CALL, callId: 'c3' }, SUMMARY);
  panel.showToolCall({ callId: 'c3', state: 'waiting', waitingFor: 'approval', answerHint: 'button' });
  assert.match(note(2).textContent, /only a button/);
});

test('a question that was answered with a no loses its buttons and says that nothing ran, and what was said', () => {
  const { panel, cards } = setup();
  const note = () => cards()[0].querySelector('.tool-note');
  panel.handle(CALL, SUMMARY);
  panel.showToolCall({ callId: 'c1', state: 'asked', isQuestionOpen: true, answerHint: 'yesOrNo' });
  assert.equal(note().textContent, 'Say yes or no, or press a button.');
  panel.showToolCall({ callId: 'c1', state: 'asked', isQuestionOpen: false, approval: { by: 'voice', decision: 'deny', words: 'No, not now, thanks.' } });
  assert.deepEqual([cards()[0].querySelector('.tool-decision').hidden, note().textContent], [true, 'Not run. You said "No, not now, thanks."']);
  panel.showToolCall({ callId: 'c1', state: 'asked', isQuestionOpen: false, approval: { by: 'voice', decision: 'none', words: '' } });
  assert.equal(note().textContent, 'Not run.');
});

test('a card shows the real name of a tool whose sent name had to change', () => {
  const { container, panel } = setup();
  panel.handle({ ...CALL, name: 'shop__caf__menu' }, SUMMARY);
  panel.showToolCall({ callId: 'c1', state: 'running', toolName: 'café_menu' });
  panel.handle({ ...CALL, callId: 'c2' }, SUMMARY);
  panel.showToolCall({ callId: 'c2', state: 'running', toolName: 'read' });
  assert.deepEqual(
    container.querySelectorAll('.tool-name').map((node) => [node.textContent, node.title]),
    [
      ['café_menu', 'shop__caf__menu'],
      ['files__read', 'files__read'],
    ],
  );
});

test('a press that was on its way when a question came up, or right after another answer, does not count', () => {
  const { panel, decisions, cards } = setup();
  const press = (index, fields) => findByText(cards()[index].querySelector('.tool-decision'), 'button', 'Allow once').dispatch('click', fields);
  for (const callId of ['c1', 'c2']) {
    panel.handle({ ...CALL, callId }, SUMMARY);
    panel.showToolCall({ callId, state: 'waiting', waitingFor: 'approval' });
  }
  press(0, { timeStamp: performance.now() });
  assert.deepEqual(decisions, []);
  press(0);
  press(1, { timeStamp: performance.now() });
  assert.deepEqual(decisions, [['c1', 'once']]);
  press(1);
  assert.deepEqual(decisions.at(-1), ['c2', 'once']);
});

test('a key held down does not answer, and a card that moves the buttons makes them wait again', () => {
  const { panel, decisions, cards } = setup();
  panel.handle(CALL, SUMMARY);
  panel.showToolCall({ callId: 'c1', state: 'waiting', waitingFor: 'approval' });
  const button = findByText(cards()[0], 'button', 'Allow once');
  let stopped = 0;
  const preventDefault = () => (stopped += 1);
  button.dispatch('keydown', { key: 'Enter', repeat: false, preventDefault });
  button.dispatch('keydown', { key: 'Enter', repeat: true, preventDefault });
  assert.equal(stopped, 1);
  const alreadyPressed = performance.now() + 499;
  panel.handle({ ...CALL, callId: 'c2' }, SUMMARY);
  button.dispatch('click', { timeStamp: alreadyPressed });
  assert.deepEqual(decisions, []);
});
