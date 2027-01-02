import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { createConversationPanel } from '../src/ui/conversation-panel.js';
import { installFakeDom, texts } from './helpers/fake-dom.js';

const dom = installFakeDom();
const translate = createTranslator('en');
const EMPTY_SUMMARY = { latencyByTurn: {} };

function setup() {
  const sent = [];
  const container = dom.container('section');
  const panel = createConversationPanel(container, { translate, onSendText: (text) => sent.push(text) && true });
  return { container, panel, sent };
}

test('the empty note shows until the first words arrive', () => {
  const { container, panel } = setup();
  panel.setIdleHint('Press Start to begin.');
  assert.deepEqual(texts(container, '.empty'), ['Press Start to begin.']);
  panel.setIdleHint('Connecting...');
  assert.deepEqual(texts(container, '.empty'), ['Connecting...']);
  panel.handle({ type: 'user.partial', turnId: 'u1', delta: 'Hi ' }, EMPTY_SUMMARY);
  assert.deepEqual(texts(container, '.empty'), []);
});

test('the empty note can carry a link and a button that runs an action', () => {
  const { container, panel } = setup();
  let pressed = 0;
  panel.setIdleHint('Add a key.', {
    link: { href: 'https://example.com/key', text: 'Get a key' },
    action: {
      iconName: 'playCircle',
      text: 'Try the demo',
      onClick: () => {
        pressed += 1;
      },
    },
  });
  assert.equal(container.querySelector('.empty').querySelector('a').getAttribute('href'), 'https://example.com/key');
  container.querySelector('.empty-action').querySelector('button').dispatch('click');
  assert.equal(pressed, 1);
  panel.setIdleHint('Press Start.');
  assert.equal(container.querySelector('.empty-action'), null);
});

test('partial words build a faded bubble that the final text replaces', () => {
  const { container, panel } = setup();
  panel.handle({ type: 'user.partial', turnId: 'u1', delta: 'Hel' }, EMPTY_SUMMARY);
  panel.handle({ type: 'user.partial', turnId: 'u1', delta: 'lo' }, EMPTY_SUMMARY);
  const bubble = container.querySelector('.bubble');
  assert.ok(bubble.classList.contains('partial'));
  assert.equal(bubble.querySelector('.text').textContent, 'Hello');
  panel.handle({ type: 'user.final', turnId: 'u1', text: 'Hello there' }, EMPTY_SUMMARY);
  assert.equal(bubble.querySelector('.text').textContent, 'Hello there');
  assert.equal(bubble.classList.contains('partial'), false);
  assert.ok(bubble.classList.contains('user'));
});

test('a caller turn that ends without a word leaves no bubble', () => {
  const { container, panel } = setup();
  panel.handle({ type: 'vad.start', turnId: 'u1' }, EMPTY_SUMMARY);
  panel.handle({ type: 'user.final', turnId: 'u1', text: '' }, EMPTY_SUMMARY);
  assert.equal(container.querySelectorAll('.bubble').length, 0);
});

test('a cancelled answer keeps the words it already said', () => {
  const { container, panel } = setup();
  panel.handle({ type: 'bot.partial', turnId: 'r1', delta: 'It usually' }, EMPTY_SUMMARY);
  panel.handle({ type: 'bot.final', turnId: 'r1', text: null, cancelled: true }, EMPTY_SUMMARY);
  assert.equal(container.querySelector('.bubble.bot').querySelector('.text').textContent, 'It usually');
});

test('reply delay and interruption tags are added to the answer bubble', () => {
  const { container, panel } = setup();
  panel.handle({ type: 'audio.out.start', turnId: 'r1' }, { latencyByTurn: { r1: 640 } });
  panel.handle({ type: 'interrupted', turnId: 'r1' }, EMPTY_SUMMARY);
  assert.deepEqual(texts(container.querySelector('.bubble.bot'), '.tag'), ['reply 0.64s', 'interrupted']);
});

test('typed text is sent and the box is cleared, and support decides the note and the box', () => {
  const { container, panel, sent } = setup();
  const input = container.querySelector('input');
  const sendButton = container.querySelector('form').querySelectorAll('button').at(-1);
  assert.equal(sendButton.textContent, 'Send');
  assert.equal(sendButton.title, 'Send');
  assert.equal(sendButton.querySelector('svg').dataset.icon, 'send');
  panel.setTextInput({ supported: true, enabled: true });
  input.value = 'hello';
  container.querySelector('form').dispatch('submit');
  assert.deepEqual(sent, ['hello']);
  assert.equal(input.value, '');
  panel.setTextInput({ supported: false, enabled: true });
  assert.equal(input.disabled, true);
  assert.equal(container.querySelector('.composer-area').querySelector('p').hidden, false);
  panel.setTextInput({ supported: true, enabled: false });
  assert.equal(input.disabled, true);
});

test('reset clears every bubble and brings the empty note back', () => {
  const { container, panel } = setup();
  panel.setIdleHint('Press Start to begin.');
  panel.handle({ type: 'bot.final', turnId: 'r1', text: 'Done' }, EMPTY_SUMMARY);
  panel.reset();
  assert.equal(container.querySelectorAll('.bubble').length, 0);
  assert.deepEqual(texts(container, '.empty'), ['Press Start to begin.']);
});

test('errors and notices appear as a system note in the conversation', () => {
  const { container, panel } = setup();
  panel.handle({ type: 'error', message: 'HTTP 401: bad key' }, EMPTY_SUMMARY);
  panel.showNotice('Add your key');
  assert.deepEqual(texts(container, '.system-note'), ['Error: HTTP 401: bad key', 'Add your key']);
});

test('a model that keeps thinking after its turn shows a note until its answer starts, and a closed connection says why', () => {
  const { container, panel } = setup();
  panel.handle({ type: 'work.start' }, EMPTY_SUMMARY);
  assert.deepEqual(texts(container, '.working'), ['The model is still thinking. Its answer will follow.']);
  panel.handle({ type: 'audio.out.start', turnId: 'b2' }, { latencyByTurn: {} });
  assert.deepEqual(texts(container, '.working'), []);
  panel.handle({ type: 'work.start' }, EMPTY_SUMMARY);
  panel.handle({ type: 'work.end' }, EMPTY_SUMMARY);
  assert.deepEqual(texts(container, '.working'), []);
  panel.handle({ type: 'disconnected', reason: 'idle' }, EMPTY_SUMMARY);
  panel.handle({ type: 'disconnected', reason: 'other' }, EMPTY_SUMMARY);
  assert.deepEqual(texts(container, '.system-note').slice(-2), [
    'Nothing was sent for 2 minutes, so the connection was closed. Start again for a new session.',
    'The server closed the connection.',
  ]);
});

test('a saved record is shown again with its heading, delays, interruptions and the errors it ended with', () => {
  const { container, panel } = setup();
  panel.handle({ type: 'bot.final', turnId: 'live-1', text: 'Still on screen' }, EMPTY_SUMMARY);
  panel.showRecord({
    heading: 'Session of 25 Nov',
    turns: [
      { role: 'user', text: 'Tell me a story' },
      { role: 'bot', text: 'Once upon a time', latencyMs: 640, interrupted: true },
      { role: 'bot', text: 'The end.' },
    ],
    notes: ['error.noSdpAnswer', 'HTTP 500'],
  });
  assert.deepEqual(texts(container, '.text'), ['Tell me a story', 'Once upon a time', 'The end.'], 'the live bubbles are gone');
  assert.deepEqual(texts(container, '.tag'), ['reply 0.64s', 'interrupted']);
  assert.deepEqual(texts(container, '.system-note'), ['Session of 25 Nov', 'Error: The provider did not return a connection answer.', 'Error: HTTP 500']);
});

test('a tag for a turn that has no bubble is dropped', () => {
  const { container, panel } = setup();
  panel.handle({ type: 'interrupted', turnId: 'never-shown' }, EMPTY_SUMMARY);
  assert.deepEqual(texts(container, '.tag'), []);
});
