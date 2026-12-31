import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockTransportFor } from '../src/adapters/mock/index.js';
import { mockContentFor } from '../src/i18n/mock-content.js';
import { ADAPTERS, MODEL_PRICES, PLATFORMS, createDemoTransport, createPriceBook, createSession, defaultSettings, findAdapter } from '../src/engine.js';
import { mountConversation, mountEventLog, mountMetrics, mountWaveform } from '../src/components.js';
import { installFakeDom, texts } from './helpers/fake-dom.js';
import { createManualClock } from './helpers/manual-clock.js';

const dom = installFakeDom();
const WHOLE_DIALOGUE_MS = 60_000;
const logRowCount = (host) => host.querySelector('.log-rows')?.children.length ?? 0;

Object.assign(globalThis, {
  window: { devicePixelRatio: 2 },
  getComputedStyle: () => ({ color: '#1f6253' }),
  requestAnimationFrame: (callback) => setTimeout(callback, 16),
  cancelAnimationFrame: (frameId) => clearTimeout(frameId),
});

function demoSession(adapterId = 'gemini-live', pricing = null) {
  const clock = createManualClock();
  const adapter = findAdapter(adapterId);
  const settings = defaultSettings(adapter.fields);
  const transport = createMockTransportFor(adapter, mockContentFor('en'), clock);
  const session = createSession({ adapter, settings, transport, prices: MODEL_PRICES[settings.model], clock, ...pricing });
  return { clock, session };
}

test('the engine entry lists every engine and platform and builds a demo transport without a screen', () => {
  assert.deepEqual(ADAPTERS.map((adapter) => adapter.id).sort(), ['gemini-live', 'openai-live', 'openai-realtime']);
  assert.deepEqual(
    PLATFORMS.map((platform) => platform.id),
    ['google', 'openai'],
  );
  for (const adapter of ADAPTERS) {
    const transport = createDemoTransport(adapter.id, { language: 'ko' });
    assert.equal(typeof transport.open, 'function');
    assert.equal(typeof transport.close, 'function');
  }
});

test('a session from the engine entry runs the demo dialogue with no screen at all', () => {
  const { clock, session } = demoSession();
  const states = [];
  const answers = [];
  session.on('event', (event) => {
    if (event.type === 'state') states.push(event.state);
    if (event.type === 'bot.final') answers.push(event.text);
  });
  session.start();
  clock.advance(WHOLE_DIALOGUE_MS);
  session.close();
  assert.ok(states.includes('ready'));
  assert.equal(states.at(-1), 'closed');
  assert.ok(answers.length > 0);
});

test('the conversation, event log and metrics parts follow a session they are connected to', () => {
  const conversationHost = dom.container('div');
  const logHost = dom.container('div');
  const metricsHost = dom.container('div');
  const conversation = mountConversation(conversationHost, { language: 'ko', hint: 'Press start.' });
  const eventLog = mountEventLog(logHost);
  const metrics = mountMetrics(metricsHost);
  assert.deepEqual(texts(conversationHost, '.empty'), ['Press start.']);
  assert.equal(conversationHost.querySelector('.voice-open'), null, 'no voice mode button unless the host handles it');
  const { clock, session } = demoSession();
  conversation.connect(session);
  eventLog.connect(session);
  metrics.connect(session);
  session.start();
  clock.advance(WHOLE_DIALOGUE_MS);
  assert.ok(conversationHost.querySelectorAll('.bubble').length > 0);
  assert.ok(logRowCount(logHost) > 0);
  assert.notEqual(texts(metricsHost, 'dd')[4], '0');
  session.close();
  eventLog.destroy();
  conversation.destroy();
  metrics.destroy();
  assert.equal(logHost.children.length, 0, 'destroy empties the host element');
});

test('the metrics part shows the cost lines of the session it follows, and dates prices that came without a date', () => {
  const host = dom.container('div');
  const metrics = mountMetrics(host, { pricesDate: '2027-02-03' });
  assert.deepEqual(texts(host, 'p'), [], 'there is nothing to explain yet');
  const follow = (pricing) => {
    const { clock, session } = demoSession('openai-realtime', pricing);
    metrics.connect(session);
    session.start();
    clock.advance(WHOLE_DIALOGUE_MS);
    session.close();
    return texts(host, 'p').join(' ');
  };
  const { pricesId, pricesDate } = createPriceBook().current();
  assert.ok(follow({ priceBook: createPriceBook() }).endsWith(`Price table ${pricesDate} (${pricesId}).`));
  const [voiceName, , transcriptionName] = texts(host, '.cost-part');
  assert.deepEqual([voiceName, transcriptionName], ['Voice gpt-realtime-2.1', 'Transcription gpt-transcribe']);
  const voiceOnly = follow(null);
  assert.match(voiceOnly, /^Left out because its price is not known: Transcription gpt-transcribe\. /);
  assert.match(voiceOnly, /Price table 2027-02-03 \(\w+\)\.$/);
  metrics.destroy();
});

test('a waveform part is the view the session audio draws into, for the model or the microphone', () => {
  const host = dom.container('div');
  const waveform = mountWaveform(host, { kind: 'microphone' });
  assert.equal(typeof waveform.attach, 'function');
  assert.equal(typeof waveform.detach, 'function');
  assert.ok(host.querySelector('.mic-wave'));
  waveform.destroy();
  assert.equal(host.children.length, 0);
});

test('a part on a real element draws in its own shadow root with the stylesheet and the theme it was given', () => {
  const host = dom.shadowHost();
  const sent = [];
  const conversation = mountConversation(host, {
    theme: 'dark',
    assetBaseUrl: 'https://cdn.example.test/voice/',
    onSendText: (text) => sent.push(text) > 0,
    onVoiceMode: () => sent.push('voice mode'),
  });
  const [stylesheet, scope] = host.shadowRoot.children;
  assert.equal(host.children.length, 0);
  assert.equal(stylesheet.getAttribute('href') ?? stylesheet.href, 'https://cdn.example.test/voice/style.css');
  assert.equal(scope.dataset.theme, 'dark');
  assert.equal(scope.querySelector('.panel').getAttribute('part'), 'conversation');

  conversation.setHint('Say something.');
  assert.deepEqual(texts(scope, '.empty'), ['Say something.']);
  conversation.showNotice('Connected to the test server.');
  assert.deepEqual(texts(scope, '.system-note'), ['Connected to the test server.']);
  conversation.reset();
  assert.deepEqual(texts(scope, '.system-note'), []);
  const form = scope.querySelector('form');
  form.querySelector('input').value = 'typed by the host';
  form.dispatch('submit');
  scope.querySelector('.voice-open').dispatch('click');
  assert.deepEqual(sent, ['typed by the host', 'voice mode'], 'the host takes typed text and the voice mode button');
  conversation.destroy();
  assert.equal(host.shadowRoot.children.length, 0);
  const again = mountEventLog(host, { theme: 'sepia' });
  assert.equal(host.shadowRoot.children[1].dataset.theme, undefined, 'a theme that does not exist is ignored');
  again.destroy();
});

test('typed text goes to the connected session when the host does not take it, and nowhere before that', () => {
  const host = dom.container('div');
  const conversation = mountConversation(host);
  const form = host.querySelector('form');
  const typeAndSend = (text) => {
    form.querySelector('input').value = text;
    form.dispatch('submit');
    return form.querySelector('input').value;
  };
  assert.equal(typeAndSend('too early'), 'too early', 'with no session the text stays in the box');
  const { clock, session } = demoSession();
  const typed = [];
  session.on('event', (event) => {
    if (event.typed) typed.push(event.text);
  });
  conversation.connect(session);
  session.start();
  clock.advance(1000);
  assert.equal(typeAndSend('hello'), '', 'sent text clears the box');
  assert.deepEqual(typed, ['hello']);
  session.close();
  conversation.destroy();
});

test('a waveform of a kind that does not exist is drawn as the model one', () => {
  const host = dom.container('div');
  const waveform = mountWaveform(host, { kind: 'speaker-left' });
  assert.ok(host.querySelector('.waveform'));
  assert.equal(host.querySelector('.mic-wave'), null);
  waveform.destroy();
});
