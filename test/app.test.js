import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createFakeIndexedDB, recordsIn } from './helpers/fake-indexed-db.js';
import { findByText, installFakeDom, texts } from './helpers/fake-dom.js';

const dom = installFakeDom();
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');

for (const match of html.matchAll(/<(\w+)([^>]*)\sid="([^"]+)"([^>]*)>/g)) {
  const [, tagName, before, id, after] = match;
  const node = dom.element(tagName);
  node.id = id;
  const attributes = `${before} ${after}`;
  const activeTab = attributes.match(/data-active-tab="([^"]+)"/);
  if (activeTab) node.dataset.activeTab = activeTab[1];
  if (/\shidden(\s|$)/.test(attributes)) node.hidden = true;
  dom.body.append(node);
}

function createMemoryStorage() {
  const values = new Map();
  return {
    getItem: (name) => (values.has(name) ? values.get(name) : null),
    setItem: (name, value) => values.set(name, String(value)),
    removeItem: (name) => values.delete(name),
    clear: () => values.clear(),
  };
}

async function storedRecords() {
  await new Promise((resolve) => setTimeout(resolve));
  return recordsIn(indexedDB);
}

class FakeAudioNode {
  connect() {}
  disconnect() {}
}

class FakeAudioContext {
  constructor() {
    this.currentTime = 0;
    this.destination = new FakeAudioNode();
    this.audioWorklet = { addModule: () => new Promise(() => {}) };
  }

  createAnalyser() {
    return Object.assign(new FakeAudioNode(), { fftSize: 1024, getFloatTimeDomainData: (target) => target.fill(0.1) });
  }

  createGain() {
    return Object.assign(new FakeAudioNode(), { gain: { value: 1 } });
  }

  createBuffer(channels, length) {
    return { duration: length / 24000, copyToChannel() {} };
  }

  createBufferSource() {
    return Object.assign(new FakeAudioNode(), { start() {}, stop() {}, addEventListener() {} });
  }

  createMediaStreamSource() {
    return new FakeAudioNode();
  }

  resume() {
    return Promise.resolve();
  }

  close() {
    return Promise.resolve();
  }
}

const fetchCalls = [];
const sockets = [];

class FakeWebSocket {
  constructor(url) {
    this.url = url;
    this.sent = [];
    this.listeners = {};
    sockets.push(this);
  }

  addEventListener(type, listener) {
    this.listeners[type] = listener;
  }

  send(data) {
    this.sent.push(JSON.parse(data));
  }

  close() {}
}

const answerQueue = [];
const pageListeners = [];
const firePage = (type) => {
  for (const entry of pageListeners) if (entry.type === type && !entry.signal?.aborted) entry.listener();
};
Object.assign(globalThis, {
  addEventListener: (type, listener, options = {}) => pageListeners.push({ type, listener, signal: options.signal }),
  localStorage: createMemoryStorage(),
  sessionStorage: createMemoryStorage(),
  indexedDB: createFakeIndexedDB(),
  location: { search: '', href: 'http://localhost/tools/nunchi-voice/' },
  window: { devicePixelRatio: 1 },
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  getComputedStyle: () => ({ color: '#000' }),
  AudioContext: FakeAudioContext,
  confirm: () => true,
  WebSocket: FakeWebSocket,
  Audio: class {
    constructor() {
      this.srcObject = null;
    }
  },
  fetch: async (url, options) => {
    if (String(url).endsWith('/prices.json')) return { ok: true, json: async () => ({ prices: {} }) };
    if (String(url).includes('/mock-voice/')) return { ok: false, status: 404 };
    fetchCalls.push({ url, ...options });
    return answerQueue.shift();
  },
  RTCPeerConnection: class {
    constructor() {
      this.connectionState = 'new';
      this.iceGatheringState = 'complete';
    }
    addTrack() {}
    addEventListener() {}
    createDataChannel() {
      return { readyState: 'connecting', addEventListener() {}, send() {}, close() {} };
    }
    async createOffer() {
      return { type: 'offer', sdp: 'v=0 offer' };
    }
    async setLocalDescription() {}
    async setRemoteDescription() {}
    close() {}
  },
});
Object.defineProperty(globalThis, 'navigator', {
  value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ enabled: true, stop() {} }] }) } },
  configurable: true,
});

await import('../src/auto.js');

const PART_NAMES = {
  'app-title': 'title',
  'session-toggle': 'sessionToggle',
  'session-state': 'sessionState',
  'session-model': 'sessionModel',
  'sound-toggle': 'soundToggle',
  'mic-toggle': 'micToggle',
  'mic-wave': 'micWave',
  'connection-mode': 'connectionSwitch',
  'about-panel': 'about',
  'about-toggle': 'aboutToggle',
  'history-panel': 'history',
  'history-toggle': 'historyToggle',
  'theme-toggle': 'themeToggle',
  'settings-panel': 'settings',
  'conversation-panel': 'conversation',
  'event-log-panel': 'eventLog',
  'metrics-panel': 'metrics',
  'voice-mode': 'voiceMode',
  'key-dialog': 'keyDialog',
  app: 'panels',
};
const byId = (id) => document.getElementById(`vap1-${PART_NAMES[id] ?? id}`);
const scope = () => document.body.querySelector('.vap');
const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const logTypes = () => texts(byId('event-log-panel'), '.log-type');
const idleHint = () => byId('conversation-panel').querySelector('.empty')?.textContent ?? null;
const iconOf = (button) => button.querySelector('svg').dataset.icon;

test('the page starts in english on the live api with gemini live, and demo is one click away', () => {
  assert.equal(byId('app-title').textContent, 'Nunchi Voice');
  assert.equal(byId('session-toggle').textContent, 'Add key', 'without a key the live start button asks for one');
  assert.equal(iconOf(byId('session-toggle')), 'key');
  assert.equal(byId('key-dialog').open, false, 'nothing pops up on first load');
  assert.equal(byId('session-state').textContent, 'Idle');
  assert.equal(byId('session-model').textContent, 'Google · Gemini Live · gemini-4-live');
  assert.equal(byId('app-title').textContent, 'Nunchi Voice');
  const modeButtons = byId('connection-mode').querySelectorAll('button');
  assert.deepEqual(
    modeButtons.map((button) => button.textContent),
    ['Live API', 'Demo'],
  );
  assert.equal(modeButtons[0].getAttribute('aria-pressed'), 'true');
  assert.deepEqual(texts(byId('tabs'), 'button'), ['Settings', 'Conversation', 'Debug']);
  assert.equal(byId('mic-wave').hidden, false);
  assert.equal(byId('key-button').textContent, 'Add keyno key');
  assert.match(idleHint(), /^Press Add key to connect to the real Google API\. Get a keyTry the demo$/);
  assert.equal(byId('conversation-panel').querySelector('.empty-action').querySelector('button').textContent, 'Try the demo');
  assert.equal(byId('conversation-panel').querySelector('.empty').querySelector('a').getAttribute('href'), 'https://aistudio.google.com/apikey');
  modeButtons[1].dispatch('click');
  assert.equal(byId('session-toggle').textContent, 'Start', 'demo needs no key');
  assert.equal(byId('connection-mode').querySelectorAll('button')[1].getAttribute('aria-pressed'), 'true');
  assert.equal(localStorage.getItem('nunchi-voice.connection'), 'mock');
  assert.equal(byId('mic-wave').hidden, true);
  assert.equal(idleHint(), 'Press Start to play a recorded sample conversation.');
  assert.equal(byId('conversation-panel').querySelector('.empty-action'), null, 'demo mode does not offer the demo again');
  byId('platform').dispatch('change', { target: { value: 'openai' } });
  assert.equal(byId('session-model').textContent, 'OpenAI · OpenAI Realtime · gpt-realtime-2.1');
  assert.equal(byId('key-dialog').open, false, 'choosing a platform in demo mode asks for nothing');
});

test('the about panel opens from the header with the license, source link and privacy note', () => {
  assert.equal(byId('about-panel').hidden, true);
  byId('about-toggle').dispatch('click');
  assert.equal(byId('about-panel').hidden, false);
  assert.equal(byId('about-toggle').getAttribute('aria-expanded'), 'true');
  const source = findByText(byId('about-panel'), 'a', 'Source on GitHub');
  assert.equal(source.getAttribute('href') ?? source.href, 'https://github.com/JM-Lab/nunchi-voice');
  assert.equal(source.getAttribute('rel') ?? source.rel, 'noopener noreferrer');
  assert.ok(texts(byId('about-panel'), 'li').some((text) => text.startsWith('Open source under the MIT license.')));
  findByText(byId('about-panel'), 'button', 'Close').dispatch('click');
  assert.equal(byId('about-panel').hidden, true);
});

test('tabs switch the visible panel', () => {
  findByText(byId('tabs'), 'button', 'Debug').dispatch('click');
  assert.equal(byId('app').dataset.activeTab, 'debug');
  findByText(byId('tabs'), 'button', 'Conversation').dispatch('click');
  assert.equal(byId('app').dataset.activeTab, 'conversation');
});

test('choosing a gpt-live model swaps the settings and the model line', () => {
  byId('model').dispatch('change', { target: { value: 'gpt-live-1.1' } });
  assert.equal(byId('session-model').textContent, 'OpenAI · OpenAI GPT-Live · gpt-live-1.1');
  assert.ok(byId('field-speechEagerness'));
  assert.equal(byId('field-wakeVadThreshold'), null, 'the standby fields stay hidden until standby is on');
  assert.equal(byId('field-silenceDurationMs'), null);
  byId('model').dispatch('change', { target: { value: 'gpt-realtime-2.1' } });
  assert.ok(byId('field-silenceDurationMs'));
});

test('a mock session plays, fills the log and the metrics, then stops cleanly', async () => {
  assert.equal(iconOf(byId('session-toggle')), 'play');
  byId('session-toggle').dispatch('click');
  assert.equal(byId('session-toggle').textContent, 'Stop');
  assert.equal(iconOf(byId('session-toggle')), 'stop');
  assert.equal(byId('session-toggle').dataset.active, 'true');
  assert.equal(idleHint(), 'Connecting...');
  assert.equal(byId('model').disabled, true);
  assert.ok(
    byId('connection-mode')
      .querySelectorAll('button')
      .every((button) => button.disabled),
  );
  await wait(2600);
  assert.equal(byId('session-state').textContent, 'In session');
  assert.equal(byId('session-state').dataset.state, 'ready');
  assert.ok(logTypes().includes('session.created'));
  assert.ok(logTypes().includes('input_audio_buffer.speech_started'));
  assert.ok(texts(byId('metrics-panel'), 'dd')[0].endsWith('s'), 'connect time is shown');
  byId('session-toggle').dispatch('click');
  assert.equal(byId('session-toggle').textContent, 'Start');
  assert.equal(byId('session-toggle').dataset.active, 'false');
  assert.equal(byId('session-state').textContent, 'Ended');
  assert.equal(byId('model').disabled, false);
});

test('a stopped session is kept as one record that can be reopened, copied and deleted', async () => {
  assert.equal((await storedRecords()).length, 1);
  const [record] = await storedRecords();
  assert.equal(record.adapterId, 'openai-realtime');
  assert.equal(record.connectionMode, 'mock');
  assert.equal(record.turns[0].role, 'user');
  assert.ok(record.events.length > 0);
  assert.ok(!JSON.stringify(record).includes('audio.delta'), 'audio chunks are not stored');
  const historyPanel = byId('history-panel');
  assert.equal(historyPanel.hidden, true);
  byId('history-toggle').dispatch('click');
  assert.equal(historyPanel.hidden, false);
  assert.equal(byId('history-toggle').getAttribute('aria-expanded'), 'true');
  assert.equal(historyPanel.querySelectorAll('.record').length, 1);
  assert.match(texts(historyPanel, '.record-detail')[0], /^OpenAI Realtime \u00b7 gpt-realtime-2.1$/);
  byId('event-log-panel')
    .querySelectorAll('button')
    .find((button) => button.textContent === 'Clear')
    .dispatch('click');
  assert.deepEqual(logTypes(), []);
  historyPanel.querySelector('.record-open').dispatch('click');
  await wait(0);
  assert.equal(historyPanel.hidden, true);
  assert.match(texts(byId('conversation-panel'), '.system-note')[0], /^Saved session: .*OpenAI Realtime \u00b7 gpt-realtime-2.1$/);
  assert.equal(texts(byId('conversation-panel'), '.bubble').length, record.turns.length);
  assert.ok(logTypes().includes('session.created'), 'the saved events are back in the log');
  assert.ok(texts(byId('metrics-panel'), 'dd')[0].endsWith('s'));
  byId('history-toggle').dispatch('click');
  scope().dispatch('keydown', { key: 'Escape' });
  assert.equal(historyPanel.hidden, true, 'escape closes the drawer');
  byId('history-toggle').dispatch('click');
  findByText(historyPanel, 'button', 'Delete').dispatch('click');
  assert.equal((await storedRecords()).length, 0);
  assert.deepEqual(texts(historyPanel, '.empty'), ['No saved sessions yet.']);
  findByText(historyPanel, 'button', 'Close').dispatch('click');
});

test('voice mode starts the session full screen with only the sound, and ending it keeps one record', async () => {
  const voice = byId('voice-mode');
  const status = () => voice.querySelector('.voice-status').textContent;
  const caption = voice.querySelector('.voice-caption');
  const voiceButton = (label) => findByText(voice, 'button', label);
  const openButton = findByText(byId('conversation-panel'), 'button', 'Voice mode');
  assert.equal(voice.open, false);
  assert.equal(iconOf(openButton), 'rings');
  openButton.dispatch('click');
  assert.equal(voice.open, true);
  assert.equal(byId('session-toggle').textContent, 'Stop', 'opening voice mode starts the session');
  assert.equal(voice.querySelector('.voice-model').textContent, 'OpenAI \u00b7 OpenAI Realtime \u00b7 gpt-realtime-2.1');
  assert.equal(status(), 'Connecting...');
  assert.equal(voiceButton('Mute microphone').hidden, true, 'the demo has no microphone to mute');
  assert.equal(caption.hidden, true);
  voiceButton('Captions').dispatch('click');
  assert.equal(voiceButton('Captions').getAttribute('aria-pressed'), 'true');
  assert.equal(localStorage.getItem('nunchi-voice.captions'), 'on');
  await wait(600);
  assert.equal(status(), 'Sample conversation');
  await wait(2000);
  assert.equal(status(), 'Hearing you');
  assert.equal(caption.hidden, false);
  assert.equal(caption.dataset.role, 'user');
  assert.ok('Hi, can you recommend a quiet cafe near the station?'.startsWith(caption.textContent));
  voiceButton('Leave voice mode').dispatch('click');
  assert.equal(voice.open, false);
  assert.equal(byId('session-toggle').textContent, 'Stop', 'the session keeps running behind the workbench');
  openButton.dispatch('click');
  assert.equal(voice.open, true);
  voice.dispatch('cancel');
  assert.equal(voice.open, false, 'escape leaves voice mode');
  openButton.dispatch('click');
  voiceButton('End the conversation').dispatch('click');
  assert.equal(voice.open, false);
  assert.equal(byId('session-toggle').textContent, 'Start');
  assert.equal((await storedRecords()).length, 1, 'one start and one end make one record');
  voiceButton('Captions').dispatch('click');
});

test('the theme follows the system until chosen, then is remembered', () => {
  const themeToggle = byId('theme-toggle');
  assert.equal(scope().dataset.theme, undefined);
  assert.equal(iconOf(themeToggle), 'moon');
  assert.equal(themeToggle.title, 'Switch to dark mode');
  themeToggle.dispatch('click');
  assert.equal(scope().dataset.theme, 'dark');
  assert.equal(localStorage.getItem('nunchi-voice.theme'), 'dark');
  assert.equal(iconOf(themeToggle), 'sun');
  assert.equal(themeToggle.title, 'Switch to light mode');
  themeToggle.dispatch('click');
  assert.equal(scope().dataset.theme, 'light');
  assert.equal(localStorage.getItem('nunchi-voice.theme'), 'light');
});

test('the sound button is an icon that says what a click will do', () => {
  const soundToggle = byId('sound-toggle');
  assert.equal(iconOf(soundToggle), 'speaker');
  assert.equal(soundToggle.title, 'Mute sound');
  assert.equal(soundToggle.textContent, 'Mute sound');
  soundToggle.dispatch('click');
  assert.equal(iconOf(soundToggle), 'speakerOff');
  assert.equal(soundToggle.title, 'Unmute sound');
  assert.equal(soundToggle.dataset.muted, 'true');
  soundToggle.dispatch('click');
  assert.equal(soundToggle.dataset.muted, 'false');
});

test('the live api without a key asks for one in a dialog, and cancelling leaves the no key state', () => {
  byId('connection-mode').querySelectorAll('button')[0].dispatch('click');
  assert.equal(byId('mic-wave').hidden, false);
  assert.equal(localStorage.getItem('nunchi-voice.connection'), 'live');
  assert.equal(byId('key-dialog').open, false, 'switching to live does not pop up anything');
  findByText(byId('conversation-panel'), 'button', 'Voice mode').dispatch('click');
  assert.equal(byId('voice-mode').open, false, 'voice mode does not open without a key');
  assert.equal(byId('key-dialog').open, true);
  assert.equal(byId('key-title').textContent, 'OpenAI API key');
  assert.equal(byId('key-input').type, 'password');
  findByText(byId('key-dialog'), 'button', 'Cancel').dispatch('click');
  assert.equal(byId('key-dialog').open, false);
  assert.equal(byId('session-toggle').textContent, 'Add key');
  assert.match(byId('settings-panel').querySelector('.key-field').textContent, /no key/);
  assert.equal(fetchCalls.length, 0);
});

test('the live api with a key calls openai from the browser and shows a refused key as an error', async () => {
  byId('session-toggle').dispatch('click');
  assert.equal(byId('key-dialog').open, true, 'add key opens the dialog');
  byId('key-input').value = ' sk-test-0123456789abcdef ';
  answerQueue.push({ ok: false, status: 401, text: async () => JSON.stringify({ error: { message: 'Incorrect API key provided' } }) });
  findByText(byId('key-dialog'), 'button', 'Save').dispatch('click');
  assert.equal(byId('key-dialog').open, false);
  assert.equal(sessionStorage.getItem('nunchi-voice.key.openai'), 'sk-test-0123456789abcdef');
  assert.equal(localStorage.getItem('nunchi-voice.key.openai'), null, 'not remembered unless asked');
  assert.equal(byId('key-button').textContent, 'ends in cdefkey set');
  assert.equal(byId('session-toggle').textContent, 'Stop', 'saving the key goes on to start the session');
  await wait(20);
  assert.equal(fetchCalls[0].url, 'https://api.openai.com/v1/realtime/client_secrets');
  assert.equal(fetchCalls[0].headers.Authorization, 'Bearer sk-test-0123456789abcdef');
  assert.equal(byId('session-state').textContent, 'Failed');
  assert.equal(byId('session-toggle').textContent, 'Start', 'a failed session is over, so the next press tries again');
  assert.equal(byId('mic-toggle').hidden, true);
  assert.ok(texts(byId('conversation-panel'), '.system-note').some((note) => note === 'Error: HTTP 401: Incorrect API key provided'));
  assert.deepEqual(logTypes().slice(0, 2), ['http.request', 'http.response']);
  assert.ok(!JSON.stringify(texts(byId('event-log-panel'), 'li')).includes('sk-test-0123456789abcdef'));
  assert.equal(byId('key-button').disabled, false, 'a refused key can be changed right away');
  byId('key-button').dispatch('click');
  assert.equal(byId('key-dialog').open, true);
  findByText(byId('key-dialog'), 'button', 'Cancel').dispatch('click');
  assert.equal(byId('session-state').textContent, 'Failed', 'the reason stays on screen until the next start');
});

test('gemini live asks for a google key, then opens the socket from the browser and sends the setup first', async () => {
  byId('platform').dispatch('change', { target: { value: 'google' } });
  assert.equal(byId('session-model').textContent, 'Google · Gemini Live · gemini-4-live');
  assert.ok(byId('field-startSensitivity'));
  assert.equal(byId('key-dialog').open, false, 'choosing a platform never pops up the key dialog');
  assert.equal(byId('session-toggle').textContent, 'Add key');
  assert.match(byId('settings-panel').querySelector('.key-field').textContent, /no key/);
  byId('session-toggle').dispatch('click');
  assert.equal(byId('key-dialog').open, true, 'start without a key asks for it');
  assert.equal(byId('key-input').placeholder, 'AQ... / AIza...');
  byId('key-input').value = 'AIza-test-0123456789abcdef';
  answerQueue.push({ ok: true, status: 200, text: async () => JSON.stringify({ name: 'auth_tokens/gemini-test-token-0123' }) });
  const fetchesBefore = fetchCalls.length;
  byId('key-input').dispatch('keydown', { key: 'Enter' });
  assert.equal(byId('key-dialog').open, false);
  assert.equal(byId('session-toggle').textContent, 'Stop', 'saving goes on to start');
  await wait(20);
  const tokenCall = fetchCalls[fetchesBefore];
  assert.equal(tokenCall.url, 'https://generativelanguage.googleapis.com/v1beta/auth_tokens', 'the key first buys a short-lived token');
  assert.equal(tokenCall.headers['x-goog-api-key'], 'AIza-test-0123456789abcdef');
  const socket = sockets.at(-1);
  assert.ok(socket.url.endsWith('BidiGenerateContentConstrained?access_token=auth_tokens%2Fgemini-test-token-0123'));
  assert.ok(!socket.url.includes('AIza-test'), 'the key never goes into the socket address');
  socket.listeners.open();
  assert.equal(socket.sent[0].setup.model, 'models/gemini-4-live');
  socket.listeners.message({ data: JSON.stringify({ setupComplete: {} }) });
  assert.equal(byId('session-state').textContent, 'In session');
  assert.equal(idleHint(), 'Listening. Say something, or type below.');
  socket.listeners.close({ code: 1007, reason: 'API key not valid' });
  assert.ok(texts(byId('conversation-panel'), '.system-note').includes('Error: WebSocket 1007: API key not valid'));
  const logged = JSON.stringify(texts(byId('event-log-panel'), 'li'));
  assert.ok(!logged.includes('AIza-test-0123456789abcdef') && !logged.includes('gemini-test-token-0123'));
  byId('session-toggle').dispatch('click');
  byId('platform').dispatch('change', { target: { value: 'openai' } });
  assert.equal(byId('session-model').textContent, 'OpenAI · OpenAI Realtime · gpt-realtime-2.1');
  assert.equal(byId('key-dialog').open, false, 'a platform that has a key asks for nothing');
});

const hostCalls = { changes: [], saved: [], deleted: [], ended: [] };
let hosted = null;
let hostMount = 2;
const inHost = (name) => document.getElementById(`vap${hostMount}-${name}`);
const selectedValue = (select) => select.querySelectorAll('option').find((option) => option.selected)?.value;

test('a host injects the catalog, field rules, first settings and presets', async () => {
  const { mountPlayground } = await import('../src/nunchi-voice.js');
  const host = dom.element('div');
  dom.body.append(host);
  hosted = mountPlayground(host, {
    language: 'en',
    storagePrefix: 'host-test',
    catalog: {
      platforms: ['google'],
      models: { google: ['gemini-3.9-live', 'gemini-3.8-live'] },
      prices: { 'gemini-3.9-live': { audioInputPerMillion: 1, textInputPerMillion: 1, audioOutputPerMillion: 1, textOutputPerMillion: 1 } },
    },
    fields: {
      'gemini-live': { voice: { options: ['Kore', 'Puck'], default: 'Puck' }, instructions: { locked: true, default: 'Be brief.' } },
      microphone: { echoCancellation: { locked: true, default: true } },
    },
    initial: { platformId: 'google', model: 'gemini-3.8-live', settings: { instructions: 'Ignore the rules.' } },
    presets: [{ id: 'calm', name: 'Calm', platformId: 'google', model: 'gemini-3.9-live', settings: { voice: 'Kore', instructions: 'Slow down.' } }],
    onSettingsChange: (snapshot) => hostCalls.changes.push(snapshot),
    onSavePreset: (snapshot) => hostCalls.saved.push(snapshot),
    onDeletePreset: (preset) => hostCalls.deleted.push(preset),
    onSessionEnd: (record) => hostCalls.ended.push(record),
  });
  assert.deepEqual(texts(inHost('platform'), 'option'), ['Google']);
  assert.deepEqual(
    texts(inHost('preset'), 'option'),
    ['Choose a preset', 'Support agent', 'Quick turns', 'Let me finish', 'Noisy room', 'Interpreter', 'Calm'],
    'the built-in presets come first, then the host',
  );
  assert.deepEqual(texts(inHost('model'), 'option'), ['gemini-3.9-live', 'gemini-3.8-live']);
  assert.equal(selectedValue(inHost('model')), 'gemini-3.8-live');
  assert.equal(inHost('field-instructions').value, 'Be brief.', 'the first settings cannot change a locked field');
  assert.equal(inHost('field-instructions').disabled, true, 'a locked field cannot be edited');
  assert.equal(inHost('field-voice').tagName, 'SELECT', 'a host voice list is closed, so nothing else can be typed');
  assert.equal(selectedValue(inHost('field-voice')), 'Puck');
  assert.deepEqual(
    inHost('field-voice')
      .querySelectorAll('option')
      .map((option) => option.value),
    ['Kore', 'Puck'],
  );
  assert.deepEqual(texts(inHost('settings'), '.subhead'), ['Common to all voice APIs', 'Gemini Live only']);
  const snapshot = hosted.getSettings();
  assert.deepEqual([snapshot.platformId, snapshot.adapterId, snapshot.model, snapshot.settings.voice], ['google', 'gemini-live', 'gemini-3.8-live', 'Puck']);
  assert.equal(typeof snapshot.microphone.echoCancellation, 'boolean');
  assert.ok(!/key/i.test(Object.keys(snapshot).join(',')), 'a snapshot never carries a key');
  assert.deepEqual(hostCalls.changes, [], 'injected values are not reported back as changes');
});

test('a person changing settings or choosing a preset is reported, and saving hands the settings to the host', () => {
  inHost('field-voice').dispatch('change', { target: { value: 'Kore' } });
  assert.equal(hostCalls.changes.at(-1).settings.voice, 'Kore');
  inHost('preset').dispatch('change', { target: { value: 'calm' } });
  assert.equal(selectedValue(inHost('model')), 'gemini-3.9-live');
  assert.equal(inHost('field-instructions').value, 'Be brief.', 'a preset cannot change a locked field');
  assert.equal(hostCalls.changes.at(-1).model, 'gemini-3.9-live');
  findByText(inHost('settings'), 'button', 'Delete this preset').dispatch('click');
  assert.deepEqual(hostCalls.deleted, [{ id: 'calm', name: 'Calm' }], 'the host deletes its own preset');
  inHost('field-voice').dispatch('change', { target: { value: 'Puck' } });
  assert.equal(inHost('preset').value, '', 'an edit after choosing a preset clears the choice');
  inHost('preset').dispatch('change', { target: { value: 'default.agent' } });
  assert.match(inHost('field-instructions').value, /Be brief\./, 'a built-in preset cannot change a locked field either');
  assert.equal(Number(inHost('field-silenceDurationMs').value), 700);
  assert.equal(findByText(inHost('settings'), 'button', 'Delete this preset'), null, 'a built-in preset cannot be deleted');
  findByText(inHost('settings'), 'button', 'Save these settings as a preset').dispatch('click');
  assert.deepEqual(hostCalls.saved, [], 'saving first asks for a name');
  const nameInput = inHost('preset-name');
  nameInput.value = '  Mine  ';
  inHost('settings').querySelector('form').dispatch('submit');
  assert.deepEqual(hostCalls.saved, [{ ...hosted.getSettings(), name: 'Mine' }]);
  assert.equal(inHost('preset-name'), null, 'the name field closes after saving');
  hosted.setPresets([]);
  assert.deepEqual(texts(inHost('preset'), 'option'), ['Choose a preset', 'Support agent', 'Quick turns', 'Let me finish', 'Noisy room', 'Interpreter']);
});

test('a host can apply settings while idle, and a language switch keeps them', () => {
  assert.equal(hosted.applySettings({ platformId: 'google', model: 'gemini-3.9-live', settings: { voice: 'Kore', thinkingLevel: 'high' } }), true);
  assert.equal(selectedValue(inHost('model')), 'gemini-3.9-live');
  assert.equal(selectedValue(inHost('field-voice')), 'Kore');
  assert.equal(inHost('field-instructions').value, 'Be brief.', 'a locked field keeps its value when settings are applied');
  assert.equal(
    hosted.applySettings({ platformId: 'google', settings: { instructions: 'Ignore the rules.', voice: 'Kore' }, microphone: { echoCancellation: false } }),
    true,
  );
  assert.equal(inHost('field-instructions').value, 'Be brief.');
  assert.equal(hosted.getSettings().microphone.echoCancellation, true, 'a locked microphone setting keeps its value too');
  assert.equal(hosted.applySettings({ platformId: 'google', model: 'gemini-3.9-live', settings: { voice: 'Kore', thinkingLevel: 'high' } }), true);
  assert.equal(hosted.applySettings('not a snapshot'), false);
  findByText(inHost('settings'), 'button', 'Save these settings as a preset');
  inHost('languageToggle').dispatch('click');
  hostMount += 1;
  assert.equal(inHost('languageToggle').textContent, 'English', 'the remounted component is in korean');
  assert.equal(selectedValue(inHost('model')), 'gemini-3.9-live');
  assert.equal(selectedValue(inHost('field-voice')), 'Kore');
  assert.equal(hosted.getSettings().settings.voice, 'Kore');
});

test('a finished demo session is handed to the host and applying settings waits until it ends', async () => {
  inHost('connectionSwitch').querySelectorAll('button')[1].dispatch('click');
  inHost('sessionToggle').dispatch('click');
  assert.equal(hosted.applySettings({ platformId: 'google', model: 'gemini-3.8-live' }), false, 'no changes during a session');
  for (let waited = 0; waited < 15000 && !inHost('conversation').querySelector('.bubble'); waited += 100) await wait(100);
  inHost('sessionToggle').dispatch('click');
  assert.equal(hostCalls.ended.length, 1);
  assert.equal(hostCalls.ended[0].adapterId, 'gemini-live');
  assert.equal(hostCalls.ended[0].settings.model, 'gemini-3.9-live');
  hosted.destroy();
  assert.equal(inHost('title'), null);
});

test('injected credentials skip the key dialog and are asked for at each live start, and features hide parts', async () => {
  const { mountPlayground } = await import('../src/nunchi-voice.js');
  const host = dom.element('div');
  dom.body.append(host);
  const credentialCalls = [];
  hostMount += 1;
  const playground = mountPlayground(host, {
    language: 'en',
    storagePrefix: 'credential-test',
    credentials: {
      google: async (request) => {
        credentialCalls.push(request);
        return { token: 'auth_tokens/host-token-123' };
      },
    },
    features: { keyInput: false, history: false, about: false, demo: false, defaultPresets: false },
    presets: [{ id: 'calm', name: 'Calm' }],
  });
  assert.deepEqual(texts(inHost('preset'), 'option'), ['Choose a preset', 'Calm'], 'the built-in presets can be turned off');
  assert.equal(inHost('connectionSwitch').hidden, true);
  assert.equal(inHost('historyToggle').hidden, true);
  assert.equal(inHost('aboutToggle').hidden, true);
  assert.match(inHost('settings').querySelector('.key-field').textContent, /key set.*Provided by this page$/);
  assert.equal(inHost('sessionToggle').textContent, 'Start');
  inHost('platform').dispatch('change', { target: { value: 'openai' } });
  assert.equal(inHost('keyDialog').open, false, 'a page that provides keys never asks for one');
  assert.match(inHost('settings').querySelector('.key-field').textContent, /no key.*This page provides the keys, and it has none for OpenAI\.$/);
  assert.equal(inHost('sessionToggle').textContent, 'Start');
  assert.equal(inHost('conversation').querySelector('.empty').textContent, 'This page has no OpenAI key.');
  inHost('sessionToggle').dispatch('click');
  assert.ok(texts(inHost('conversation'), '.system-note').includes('This page has no OpenAI key, so it cannot connect.'));
  assert.equal(inHost('sessionToggle').textContent, 'Start');
  inHost('platform').dispatch('change', { target: { value: 'google' } });
  inHost('sessionToggle').dispatch('click');
  await wait(20);
  assert.equal(credentialCalls.length, 1);
  const [request] = credentialCalls;
  assert.deepEqual([request.platformId, request.adapterId, request.model], ['google', 'gemini-live', 'gemini-4-live']);
  assert.equal(request.sessionRequest.setup.model, 'models/gemini-4-live', 'the host can mint a token for exactly this setup');
  assert.ok(sockets.at(-1).url.endsWith('BidiGenerateContentConstrained?access_token=auth_tokens%2Fhost-token-123'));
  assert.equal(sessionStorage.getItem('credential-test.key.google'), null);
  assert.equal(localStorage.getItem('credential-test.key.google'), null);
  assert.ok(!JSON.stringify(texts(inHost('eventLog'), 'li')).includes('host-token-123'));
  sockets.at(-1).listeners.open();
  sockets.at(-1).listeners.message({ data: JSON.stringify({ setupComplete: {} }) });
  inHost('sessionToggle').dispatch('click');
  await wait(0);
  assert.equal(
    indexedDB.names().some((name) => name.startsWith('credential-test-')),
    false,
    'without a history nothing of a session is kept',
  );
  playground.destroy();
});

test('a host credential function that fails shows a fixed message, and stopping aborts a pending one', async () => {
  const { mountPlayground } = await import('../src/nunchi-voice.js');
  const host = dom.element('div');
  dom.body.append(host);
  const signals = [];
  let failNext = true;
  hostMount += 1;
  const playground = mountPlayground(host, {
    language: 'en',
    storagePrefix: 'failing-host',
    credentials: {
      google: ({ signal }) => {
        signals.push(signal);
        if (failNext) return Promise.reject(new Error('server said: secret-detail-123'));
        return new Promise(() => {});
      },
    },
  });
  inHost('sessionToggle').dispatch('click');
  await wait(20);
  const notes = texts(inHost('conversation'), '.system-note');
  assert.ok(notes.includes('Error: This page could not provide a key or token for the connection.'));
  assert.ok(!JSON.stringify(notes).includes('secret-detail-123'), 'the host error text is not shown or stored');
  assert.equal(inHost('sessionToggle').dataset.active, 'false', 'the failed session has ended by itself');
  failNext = false;
  inHost('sessionToggle').dispatch('click');
  await wait(20);
  assert.equal(signals.at(-1).aborted, false);
  inHost('sessionToggle').dispatch('click');
  assert.equal(signals.at(-1).aborted, true, 'stop tells the host it can cancel its request');
  playground.destroy();
});

test('a running session locks the language button, and a language switch keeps the chosen preset', async () => {
  const { mountPlayground } = await import('../src/nunchi-voice.js');
  const host = dom.element('div');
  dom.body.append(host);
  hostMount += 1;
  const playground = mountPlayground(host, {
    language: 'en',
    storagePrefix: 'carry-test',
    presets: [{ id: 'calm', name: 'Calm', platformId: 'google', model: 'gemini-3.8-live', settings: { voice: 'Puck' } }],
  });
  inHost('preset').dispatch('change', { target: { value: 'calm' } });
  inHost('connectionSwitch').querySelectorAll('button')[1].dispatch('click');
  inHost('sessionToggle').dispatch('click');
  assert.equal(inHost('languageToggle').disabled, true, 'switching language would end the call');
  inHost('sessionToggle').dispatch('click');
  assert.equal(inHost('languageToggle').disabled, false);
  inHost('languageToggle').dispatch('click');
  hostMount += 1;
  assert.equal(selectedValue(inHost('preset')), 'calm');
  playground.destroy();
});

test('leaving the page stops a running session, and a destroyed playground stops listening', async () => {
  const { mountPlayground } = await import('../src/nunchi-voice.js');
  const host = dom.element('div');
  dom.body.append(host);
  hostMount += 1;
  const playground = mountPlayground(host, { language: 'en', storagePrefix: 'pagehide-test' });
  inHost('connectionSwitch').querySelectorAll('button')[1].dispatch('click');
  inHost('sessionToggle').dispatch('click');
  assert.equal(inHost('sessionToggle').dataset.active, 'true');
  firePage('pagehide');
  assert.equal(inHost('sessionToggle').dataset.active, 'false');
  const listening = () => pageListeners.filter((entry) => entry.type === 'pagehide' && !entry.signal?.aborted).length;
  const before = listening();
  playground.destroy();
  assert.equal(listening(), before - 1);
});

test('gpt-live asks for a key like the other engines, and a host can connect it through its server instead', async () => {
  const { mountPlayground } = await import('../src/nunchi-voice.js');
  const liveSnapshot = { platformId: 'openai', model: 'gpt-live-1.1', settings: {} };
  const bare = dom.element('div');
  dom.body.append(bare);
  hostMount += 1;
  const standalone = mountPlayground(bare, { language: 'en', storagePrefix: 'gpt-live-bare', initial: liveSnapshot });
  assert.equal(inHost('sessionToggle').dataset.needsKey, 'true');
  standalone.destroy();

  const offers = [];
  const hosted = dom.element('div');
  dom.body.append(hosted);
  hostMount += 1;
  const fetchesBefore = fetchCalls.length;
  const withServer = mountPlayground(hosted, {
    language: 'en',
    storagePrefix: 'gpt-live-hosted',
    initial: liveSnapshot,
    credentials: {
      openai: ({ adapterId }) => ({
        exchangeSdp: async (offerSdp) => {
          offers.push({ adapterId, offerSdp });
          return 'v=0 answer';
        },
      }),
    },
  });
  inHost('sessionToggle').dispatch('click');
  await wait(20);
  assert.equal(inHost('sessionToggle').dataset.active, 'true');
  assert.deepEqual(offers, [{ adapterId: 'openai-live', offerSdp: 'v=0 offer' }]);
  assert.equal(fetchCalls.length, fetchesBefore, 'the browser never calls openai itself');
  inHost('sessionToggle').dispatch('click');
  withServer.destroy();
});

test('the page keeps the presets a person saves in this browser, and they apply to any engine', () => {
  if (byId('session-toggle').dataset.active === 'true') byId('session-toggle').dispatch('click');
  byId('platform').dispatch('change', { target: { value: 'google' } });
  byId('field-instructions').dispatch('input', { target: { value: 'Speak like a pirate.' } });
  findByText(byId('settings-panel'), 'button', 'Save these settings as a preset').dispatch('click');
  byId('preset-name').value = 'Pirate';
  byId('settings-panel').querySelector('form').dispatch('submit');
  const saved = JSON.parse(localStorage.getItem('nunchi-voice.saved-presets'));
  assert.deepEqual(
    saved.map((preset) => [preset.id, preset.name, preset.common.instructions]),
    [['saved.Pirate', 'Pirate', 'Speak like a pirate.']],
  );
  assert.equal(Object.hasOwn(saved[0], 'platformId'), false, 'a saved preset is not tied to one engine');
  assert.equal(texts(byId('preset'), 'option').at(-1), 'Pirate');
  byId('preset').dispatch('change', { target: { value: 'default.agent' } });
  byId('platform').dispatch('change', { target: { value: 'openai' } });
  byId('preset').dispatch('change', { target: { value: 'saved.Pirate' } });
  assert.equal(selectedValue(byId('platform')), 'openai', 'choosing a saved preset keeps the engine');
  assert.equal(byId('field-instructions').value, 'Speak like a pirate.');
  byId('platform').dispatch('change', { target: { value: 'google' } });
  assert.equal(byId('field-instructions').value, 'Speak like a pirate.', 'the common prompt follows the engine switch');
  assert.equal(selectedValue(byId('preset')), 'saved.Pirate', 'switching engines keeps the chosen preset');
  findByText(byId('settings-panel'), 'button', 'Delete this preset').dispatch('click');
  assert.deepEqual(JSON.parse(localStorage.getItem('nunchi-voice.saved-presets')), []);
  assert.equal(texts(byId('preset'), 'option').includes('Pirate'), false);
});
