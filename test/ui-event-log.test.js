import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { createEventLogPanel } from '../src/ui/event-log-panel.js';
import { findByText, installFakeDom } from './helpers/fake-dom.js';

const dom = installFakeDom();
const translate = createTranslator('en');

function setup() {
  const container = dom.container('div');
  const log = createEventLogPanel(container, { translate });
  log.append({ direction: 'client', message: { type: 'http.request', method: 'POST', path: '/v1/realtime/client_secrets' }, at: 0 });
  log.append({ direction: 'server', message: { type: 'response.output_audio.delta', delta: 'A'.repeat(400) }, at: 1200, audio: true });
  log.append({ direction: 'server', message: { type: 'response.output_audio_transcript.delta', delta: 'Sure' }, at: 1234.5 });
  const visibleTypes = () =>
    container
      .querySelectorAll('.log-row')
      .filter((row) => !row.hidden)
      .map((row) => row.querySelector('.log-type').textContent);
  return { container, log, visibleTypes };
}

test('rows show time, direction and a preview, and audio chunks are hidden by default', () => {
  const { container, visibleTypes } = setup();
  assert.deepEqual(visibleTypes(), ['http.request', 'response.output_audio_transcript.delta']);
  const rows = container.querySelectorAll('.log-row');
  assert.equal(rows[0].querySelector('.log-arrow').textContent, '↑');
  assert.equal(rows[2].querySelector('.log-time').textContent, '+1.234s');
  assert.equal(rows[0].querySelector('.log-preview').textContent, 'POST /v1/realtime/client_secrets');
  assert.equal(rows[2].querySelector('.log-preview').textContent, 'Sure');
});

test('filters by type text, direction and the audio switch', () => {
  const { container, visibleTypes } = setup();
  const [search, direction] = [container.querySelector('input'), container.querySelector('select')];
  search.dispatch('input', { target: { value: 'transcript' } });
  assert.deepEqual(visibleTypes(), ['response.output_audio_transcript.delta']);
  search.dispatch('input', { target: { value: '' } });
  direction.dispatch('change', { target: { value: 'client' } });
  assert.deepEqual(visibleTypes(), ['http.request']);
  direction.dispatch('change', { target: { value: 'all' } });
  container.querySelectorAll('input')[1].dispatch('change', { target: { checked: false } });
  assert.equal(visibleTypes().length, 3);
});

test('the type filter ignores upper and lower case, so one word finds the events of every engine', () => {
  const { container, log, visibleTypes } = setup();
  log.append({ direction: 'server', message: { serverContent: { outputTranscription: { text: 'Sure' } } }, at: 1300 });
  for (const typed of ['transcript', ' Transcript ']) {
    container.querySelector('input').dispatch('input', { target: { value: typed } });
    assert.deepEqual(visibleTypes(), ['response.output_audio_transcript.delta', 'serverContent.outputTranscription']);
  }
});

test('clicking a row opens its JSON with the audio payload shortened, and again closes it', () => {
  const { container } = setup();
  container.querySelectorAll('input')[1].dispatch('change', { target: { checked: false } });
  const audioRow = container.querySelectorAll('.log-row')[1];
  audioRow.querySelector('.log-line').dispatch('click');
  const json = JSON.parse(audioRow.querySelector('.log-json').textContent);
  assert.match(json.delta, /\(400 chars\)$/);
  audioRow.querySelector('.log-line').dispatch('click');
  assert.equal(audioRow.querySelector('.log-json'), null);
});

test('copy puts the visible rows with the full payload on the clipboard', async () => {
  const { container } = setup();
  let copied = null;
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      clipboard: {
        writeText: async (text) => {
          copied = text;
        },
      },
    },
    configurable: true,
  });
  await findByText(container, 'button', 'Copy JSON').dispatch('click');
  await new Promise((resolve) => setImmediate(resolve));
  const entries = JSON.parse(copied);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].direction, 'client');
});

test('clear empties the log and shows the empty note again', () => {
  const { container } = setup();
  findByText(container, 'button', 'Clear').dispatch('click');
  assert.equal(container.querySelectorAll('.log-row').length, 0);
  assert.ok(findByText(container, 'p', 'No events yet.'));
});

test('messages without a type get a label from their keys, a preview from their text, and flagged audio is hidden', () => {
  const container = dom.container('div');
  const log = createEventLogPanel(container, { translate });
  log.append({ direction: 'server', message: { setupComplete: {} }, at: 0 });
  log.append({ direction: 'server', message: {}, at: 5 });
  log.append({ direction: 'server', message: { serverContent: { outputTranscription: { text: 'Hello' } } }, at: 10 });
  log.append({ direction: 'server', message: { serverContent: { modelTurn: { parts: [{ inlineData: { data: 'B'.repeat(500) } }] } } }, at: 20, audio: true });
  const [setupRow, emptyRow, transcriptRow, audioRow] = container.querySelectorAll('.log-row');
  assert.equal(setupRow.querySelector('.log-type').textContent, 'setupComplete');
  assert.equal(emptyRow.querySelector('.log-type').textContent, '{}');
  assert.equal(emptyRow.hidden, true, 'empty keepalive messages are hidden with the audio');
  assert.equal(transcriptRow.querySelector('.log-type').textContent, 'serverContent.outputTranscription');
  assert.equal(transcriptRow.querySelector('.log-preview').textContent, 'Hello');
  assert.equal(audioRow.hidden, true);
  container.querySelectorAll('input')[1].dispatch('change', { target: { checked: false } });
  assert.equal(emptyRow.hidden, false);
  audioRow.querySelector('.log-line').dispatch('click');
  assert.match(audioRow.querySelector('.log-json').textContent, /\(500 chars\)/);
});

test('a clipboard that refuses, or a browser without one, says the copy failed, and the button goes back by itself', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const { container } = setup();
  const copyButton = findByText(container, 'button', 'Copy JSON');
  const pressCopy = async () => {
    copyButton.dispatch('click');
    await new Promise((resolve) => setImmediate(resolve));
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      clipboard: {
        writeText: async () => {
          throw new Error('NotAllowedError');
        },
      },
    },
    configurable: true,
  });
  await pressCopy();
  assert.equal(copyButton.textContent, 'Copy failed');
  context.mock.timers.tick(1200);
  assert.equal(copyButton.textContent, 'Copy JSON');
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  await pressCopy();
  assert.equal(copyButton.title, 'Copy failed');
  context.mock.timers.tick(1200);
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} } }, configurable: true });
  await pressCopy();
  assert.equal(copyButton.textContent, 'Copied');
});

test('the log keeps the newest three thousand rows and lets the oldest go', () => {
  const container = dom.container('div');
  const log = createEventLogPanel(container, { translate });
  for (let i = 0; i < 3001; i++) log.append({ direction: 'server', message: { type: `row.${i}` }, at: i });
  const rows = container.querySelectorAll('.log-type');
  assert.equal(rows.length, 3000);
  assert.equal(rows[0].textContent, 'row.1');
  assert.equal(rows.at(-1).textContent, 'row.3000');
});

test('a long event name can wrap after a dot or an underscore, and still reads as one name', () => {
  const container = dom.container('div');
  const log = createEventLogPanel(container, { translate });
  log.append({ direction: 'server', message: { type: 'conversation.item.input_audio_transcription.completed' }, at: 0 });
  const label = container.querySelector('.log-type');
  assert.equal(label.textContent, 'conversation.item.input_audio_transcription.completed');
  assert.equal(label.querySelectorAll('wbr').length, 6);
});

test('odd messages still get a row: no keys, a list inside, a web address', () => {
  const container = dom.container('div');
  const log = createEventLogPanel(container, { translate });
  log.append({ direction: 'client', message: {}, at: 0 });
  log.append({ direction: 'client', message: { items: [1, 2] }, at: 1 });
  log.append({ direction: 'client', message: { type: 'websocket.open', url: 'wss://example.test/live' }, at: 2 });
  assert.deepEqual(
    container.querySelectorAll('.log-type').map((label) => label.textContent),
    ['{}', 'items', 'websocket.open'],
  );
  assert.equal(container.querySelectorAll('.log-preview').at(-1).textContent, 'wss://example.test/live');
});

test('a log that leaves out audio keeps no row for it and offers no switch', () => {
  const container = dom.container('div');
  const log = createEventLogPanel(container, { translate, keepsQuiet: false });
  log.append({ direction: 'client', message: { audio: 'AAAA' }, at: 0, audio: true });
  log.append({ direction: 'server', message: { type: 'session.started' }, at: 10 });
  assert.equal(container.querySelectorAll('.log-row').length, 1);
  assert.equal(container.querySelector('.inline-check'), null);
});
