import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLATFORMS } from '../src/adapters/index.js';
import { createTranslator } from '../src/i18n/index.js';
import { createFrame } from '../src/playground/frame.js';
import { createHistoryDrawer } from '../src/playground/history-drawer.js';
import { createKeyFlow } from '../src/playground/key-flow.js';
import { createPresetShelf } from '../src/playground/preset-shelf.js';
import { CONNECTION_MODES, DEMO_ICON, createSessionBar } from '../src/playground/session-bar.js';
import { openPlaygroundStorage } from '../src/storage/playground-storage.js';
import { createShell } from '../src/ui/shell.js';
import { settle, until } from './helpers/fake-browser.js';
import { findByText, installFakeDom, texts } from './helpers/fake-dom.js';

const dom = installFakeDom();
const translate = createTranslator('en');
const GOOGLE = PLATFORMS.find((platform) => platform.id === 'google');
const TYPED_KEY = 'AIza-parts-test-key-4321';
let shellCount = 0;

function memoryStorage({ refuseWrites = false } = {}) {
  const values = new Map();
  return {
    getItem: (name) => (values.has(name) ? values.get(name) : null),
    setItem: (name, value) => {
      if (refuseWrites) throw new Error('QuotaExceededError');
      values.set(name, String(value));
    },
    removeItem: (name) => values.delete(name),
  };
}

function newShell() {
  shellCount += 1;
  const idFor = (name) => `parts${shellCount}-${name}`;
  return { idFor, parts: createShell(dom.container(), { idFor, stylesheetUrl: null }) };
}

function useColorScheme(context, { dark }) {
  const listeners = [];
  const original = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: dark, addEventListener: (eventName, listener, options) => listeners.push({ listener, options }) });
  context.after(() => {
    globalThis.matchMedia = original;
  });
  return listeners;
}

function newFrame({ languages = ['en', 'ko'], hostTheme = null, aboutShown = true, storage = memoryStorage() } = {}) {
  const { parts } = newShell();
  const preferences = openPlaygroundStorage({ prefix: 'frame-test', hostStorage: { localStorage: storage, sessionStorage: memoryStorage() } }).preferences;
  const languageChanges = [];
  const themeChanges = [];
  const frame = createFrame({
    parts,
    translate,
    language: 'en',
    languages,
    strings: {},
    preferences,
    hostTheme,
    aboutShown,
    freeKeyUrl: GOOGLE.keyPageUrl,
    onLanguageChange: (nextLanguage) => languageChanges.push(nextLanguage),
    onThemeChange: (theme) => themeChanges.push(theme),
    listening: { signal: new AbortController().signal },
  });
  frame.render();
  return { parts, frame, preferences, languageChanges, themeChanges, storage };
}

test('the frame draws the title, three tabs, the about panel and the name of the next language', () => {
  const { parts, frame } = newFrame();
  assert.equal(parts.title.textContent, 'Nunchi Voice');
  assert.equal(parts.scope.lang, 'en');
  assert.deepEqual(texts(parts.tabs, 'button'), ['Settings', 'Conversation', 'Debug']);
  assert.equal(parts.languageToggle.hidden, false);
  assert.equal(parts.languageToggle.title, createTranslator('ko')('language.name'));
  assert.equal(parts.aboutToggle.title, 'About');
  assert.equal(parts.aboutToggle.hidden, false);
  assert.match(parts.about.textContent, /Open source under the MIT license/);
  frame.selectTab('debug');
  assert.equal(parts.panels.dataset.activeTab, 'debug');
  assert.deepEqual(
    parts.tabs.querySelectorAll('button').map((button) => button.getAttribute('aria-selected')),
    ['false', 'false', 'true'],
  );
  parts.tabs.querySelectorAll('button')[0].dispatch('click');
  assert.equal(parts.panels.dataset.activeTab, 'settings');
});

test('the about panel opens from its button and closes from inside', () => {
  const { parts, frame } = newFrame();
  assert.equal(parts.about.hidden, true);
  parts.aboutToggle.dispatch('click');
  assert.equal(parts.about.hidden, false);
  assert.equal(parts.aboutToggle.getAttribute('aria-expanded'), 'true');
  parts.about
    .querySelectorAll('button')
    .find((button) => button.title === 'Close')
    .dispatch('click');
  assert.equal(parts.about.hidden, true);
  frame.setAboutOpen(true);
  parts.aboutToggle.dispatch('click');
  assert.equal(parts.aboutToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(newFrame({ aboutShown: false }).parts.aboutToggle.hidden, true);
});

test('the language button asks for the next language, remembers it, and hides when there is only one', () => {
  const { parts, frame, languageChanges, preferences } = newFrame();
  parts.languageToggle.dispatch('click');
  assert.deepEqual(languageChanges, ['ko']);
  assert.equal(preferences.read('language', ['en', 'ko']), 'ko');
  frame.lockLanguage(true);
  assert.equal(parts.languageToggle.disabled, true);
  frame.lockLanguage(false);
  assert.equal(parts.languageToggle.disabled, false);
  assert.equal(newFrame({ languages: ['en'] }).parts.languageToggle.hidden, true);
});

test('the theme follows the system until chosen, then the choice is kept', (context) => {
  const schemeListeners = useColorScheme(context, { dark: true });
  const { parts, preferences, storage, themeChanges } = newFrame();
  assert.equal(parts.themeToggle.title, 'Switch to light mode');
  assert.equal(parts.scope.dataset.theme, undefined, 'nothing is forced while following the system');
  assert.equal(schemeListeners.length, 1, 'a system change is watched');
  parts.themeToggle.dispatch('click');
  assert.equal(parts.scope.dataset.theme, 'light');
  assert.equal(parts.themeToggle.title, 'Switch to dark mode');
  assert.equal(preferences.read('theme', ['light', 'dark']), 'light');
  parts.themeToggle.dispatch('click');
  assert.equal(parts.scope.dataset.theme, 'dark');
  assert.deepEqual(themeChanges, ['dark', 'light', 'dark'], 'screens inside the page are told');
  const again = newFrame({ storage });
  assert.equal(again.parts.scope.dataset.theme, 'dark', 'the stored choice wins on the next visit');
});

test('a theme from the host is used when nothing is stored, and an unknown one is ignored', (context) => {
  useColorScheme(context, { dark: false });
  assert.equal(newFrame({ hostTheme: 'dark' }).parts.scope.dataset.theme, 'dark');
  const unknown = newFrame({ hostTheme: 'sepia' });
  assert.equal(unknown.parts.scope.dataset.theme, undefined);
  assert.equal(unknown.parts.themeToggle.title, 'Switch to dark mode');
});

const savedRecord = (id, text) => ({
  id,
  startedAt: '2026-12-20T10:00:00.000Z',
  durationMs: 65_000,
  connectionMode: 'mock',
  adapterId: 'gemini-live',
  model: 'gemini-3.8-live',
  turns: [{ role: 'user', text }],
  notes: [],
  events: [],
  summary: { botTurns: 1, averageLatencyMs: 640 },
  cost: 0.0123,
});

function newDrawer({ shown = true, sessionActive = false, onShowAll = null } = {}) {
  const { parts } = newShell();
  const { history: historyStore } = openPlaygroundStorage({ prefix: 'drawer-test', hostStorage: { localStorage: memoryStorage() } });
  const opened = [];
  const drawer = createHistoryDrawer({
    parts,
    translate,
    historyStore,
    shown,
    formatDate: (isoDate) => isoDate.slice(0, 10),
    engineLabel: () => 'Gemini Live',
    isSessionActive: () => sessionActive,
    onOpenRecord: (recordId) => opened.push(recordId),
    onShowAll,
  });
  drawer.renderToggle();
  return { parts, historyStore, drawer, opened };
}

test('the history drawer opens from its button, lists saved sessions and closes itself', async () => {
  const { parts, historyStore, opened } = newDrawer();
  assert.equal(parts.historyToggle.title, 'History');
  assert.equal(parts.historyToggle.hidden, false);
  historyStore.add(savedRecord('first', 'hello there'));
  parts.historyToggle.dispatch('click');
  await settle();
  assert.equal(parts.history.hidden, false);
  assert.equal(parts.historyToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(parts.history.querySelectorAll('.record').length, 1);
  assert.match(parts.history.querySelector('.record').textContent, /2026-12-20.*Demo.*Gemini Live.*1m 5s.*1 reply.*0\.64s average delay.*hello there/);
  parts.history.querySelector('.record-open').dispatch('click');
  assert.deepEqual(opened, ['first']);
  parts.history
    .querySelectorAll('button')
    .find((button) => button.title === 'Close')
    .dispatch('click');
  assert.equal(parts.history.hidden, true);
  assert.equal(parts.historyToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(newDrawer({ shown: false }).parts.historyToggle.hidden, true);
});

test('the drawer lists the latest thirty and leads to all of them when there is a screen for that', async () => {
  let shownAll = 0;
  const { parts, historyStore, drawer } = newDrawer({ onShowAll: () => (shownAll += 1) });
  for (let i = 0; i < 32; i++) historyStore.add({ ...savedRecord(`session-${String(i).padStart(2, '0')}`, `words ${i}`) });
  drawer.setOpen(true);
  await until(() => parts.history.querySelectorAll('.record').length > 0, { what: 'the list' });
  assert.equal(parts.history.querySelectorAll('.record').length, 30);
  assert.match(parts.history.querySelector('.record').textContent, /words 31/);
  findByText(parts.history, 'button', 'See all of them with their logs').dispatch('click');
  assert.equal(shownAll, 1);
  const without = newDrawer();
  without.drawer.setOpen(true);
  await settle();
  assert.equal(findByText(without.parts.history, 'button', 'See all of them with their logs'), null);
});

test('one session is deleted at once, and deleting all asks first', async () => {
  const { parts, historyStore, drawer } = newDrawer();
  historyStore.add(savedRecord('first', 'one'));
  historyStore.add(savedRecord('second', 'two'));
  historyStore.add(savedRecord('third', 'three'));
  drawer.setOpen(true);
  await settle();
  parts.history
    .querySelectorAll('button')
    .find((button) => button.title === 'Delete')
    .dispatch('click');
  await settle();
  assert.equal(parts.history.querySelectorAll('.record').length, 2);
  findByText(parts.history, 'button', 'Delete all').dispatch('click');
  await settle();
  assert.equal(parts.history.querySelector('.confirm-row').getAttribute('role'), 'alert');
  findByText(parts.history, 'button', 'Cancel').dispatch('click');
  await settle();
  assert.equal(parts.history.querySelector('.confirm-row'), null);
  assert.equal((await historyStore.list()).length, 2);
  findByText(parts.history, 'button', 'Delete all').dispatch('click');
  await settle();
  drawer.setOpen(false);
  drawer.setOpen(true);
  await settle();
  assert.equal(parts.history.querySelector('.confirm-row'), null, 'closing the drawer withdraws the question');
  findByText(parts.history, 'button', 'Delete all').dispatch('click');
  await settle();
  parts.history.querySelector('.confirm-row').querySelectorAll('button')[0].dispatch('click');
  await settle();
  assert.deepEqual(await historyStore.list(), []);
  assert.equal(parts.history.querySelector('.empty').textContent, 'No saved sessions yet.');
});

test('copying puts the record on the clipboard as json, and a missing clipboard is not an error', async (context) => {
  const { parts, historyStore, drawer } = newDrawer({ sessionActive: true });
  historyStore.add(savedRecord('first', 'copy me'));
  drawer.setOpen(true);
  await settle();
  assert.equal(parts.history.querySelector('.record-open').disabled, true, 'a running session keeps saved ones closed');
  assert.ok(texts(parts.history, 'p').includes('Stop the running session to open a saved one.'));
  const copied = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  globalThis.ClipboardItem = class FakeClipboardItem {
    constructor(contents) {
      Object.assign(this, contents);
    }
  };
  context.after(() => {
    delete globalThis.ClipboardItem;
    Object.defineProperty(globalThis, 'navigator', original);
  });
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      clipboard: {
        write: async ([item]) => {
          copied.push(await (await item['text/plain']).text());
          throw new Error('denied');
        },
      },
    },
    configurable: true,
  });
  const copyButton = parts.history.querySelectorAll('button').find((button) => button.title === 'Copy as JSON');
  copyButton.dispatch('click');
  await until(() => copied.length === 1, { what: 'the copy' });
  assert.deepEqual([JSON.parse(copied[0]).id, JSON.parse(copied[0]).events], ['first', []]);
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  copyButton.dispatch('click');
});

function newSessionBar({ demoShown = true } = {}) {
  const { parts } = newShell();
  const calls = [];
  const bar = createSessionBar({
    parts,
    translate,
    demoShown,
    onToggleSession: () => calls.push('session'),
    onToggleSound: () => calls.push('sound'),
    onToggleMicrophone: () => calls.push('microphone'),
    onChooseConnection: (mode) => calls.push(mode),
  });
  return { parts, bar, calls };
}

test('the session button says start, add key or stop, and the badge names the state', () => {
  const { parts, bar, calls } = newSessionBar();
  bar.renderSession({ sessionActive: false, needsKey: false, sessionState: 'idle' });
  assert.equal(parts.sessionToggle.textContent, 'Start');
  assert.equal(parts.sessionToggle.dataset.active, 'false');
  assert.equal(parts.sessionToggle.dataset.needsKey, 'false');
  assert.equal(parts.sessionState.textContent, 'Idle');
  bar.renderSession({ sessionActive: false, needsKey: true, sessionState: 'failed' });
  assert.equal(parts.sessionToggle.textContent, 'Add key');
  assert.equal(parts.sessionToggle.dataset.needsKey, 'true');
  assert.equal(parts.sessionState.dataset.state, 'failed');
  bar.renderSession({ sessionActive: true, needsKey: true, sessionState: 'closing' });
  assert.equal(parts.sessionToggle.textContent, 'Stop');
  assert.equal(parts.sessionToggle.dataset.active, 'true');
  assert.equal(parts.sessionToggle.dataset.needsKey, 'false', 'a running session needs no key');
  assert.equal(parts.sessionState.textContent, 'Ending');
  parts.sessionToggle.dispatch('click');
  parts.soundToggle.dispatch('click');
  parts.micToggle.dispatch('click');
  assert.deepEqual(calls, ['session', 'sound', 'microphone']);
});

test('the mute buttons say what a press will do, and the microphone button shows only when it can work', () => {
  const { parts, bar } = newSessionBar();
  bar.renderMutes({ soundMuted: false, micMuted: false, micAvailable: false });
  assert.equal(parts.soundToggle.title, 'Mute sound');
  assert.equal(parts.soundToggle.dataset.muted, 'false');
  assert.equal(parts.micToggle.hidden, true);
  bar.renderMutes({ soundMuted: true, micMuted: true, micAvailable: true });
  assert.equal(parts.soundToggle.title, 'Unmute sound');
  assert.equal(parts.micToggle.title, 'Unmute microphone');
  assert.equal(parts.micToggle.dataset.muted, 'true');
  assert.equal(parts.micToggle.hidden, false);
});

test('the connection switch marks the chosen mode, locks during a session and hides when the demo is off', () => {
  const { parts, bar, calls } = newSessionBar();
  assert.deepEqual(CONNECTION_MODES, ['live', 'mock']);
  assert.equal(DEMO_ICON, 'playCircle');
  bar.renderConnection({ connectionMode: 'live', sessionActive: false });
  const buttons = () => parts.connectionSwitch.querySelectorAll('button');
  assert.deepEqual(texts(parts.connectionSwitch, 'button'), ['Live API', 'Demo']);
  assert.deepEqual(
    buttons().map((button) => button.getAttribute('aria-pressed')),
    ['true', 'false'],
  );
  assert.equal(parts.connectionSwitch.getAttribute('aria-label'), 'Connection');
  assert.match(parts.modeNotice.textContent, /^Live API:/);
  assert.equal(parts.micWave.hidden, false);
  buttons()[1].dispatch('click');
  assert.deepEqual(calls, ['mock']);
  bar.renderConnection({ connectionMode: 'mock', sessionActive: true });
  assert.ok(buttons().every((button) => button.disabled));
  assert.match(parts.modeNotice.textContent, /^Demo:/);
  assert.equal(parts.micWave.hidden, true, 'the demo has no microphone to draw');
  const withoutDemo = newSessionBar({ demoShown: false });
  withoutDemo.bar.renderConnection({ connectionMode: 'live', sessionActive: false });
  assert.equal(withoutDemo.parts.connectionSwitch.hidden, true);
});

function newKeyFlow({ refuseWrites = false } = {}) {
  const { parts, idFor } = newShell();
  const hostStorage = { localStorage: memoryStorage({ refuseWrites }), sessionStorage: memoryStorage({ refuseWrites }) };
  const { keys: keyStore } = openPlaygroundStorage({ prefix: 'flow-test', hostStorage });
  const calls = [];
  const keyFlow = createKeyFlow({
    dialogElement: parts.keyDialog,
    translate,
    idFor,
    keyStore,
    onSettled: () => calls.push('settled'),
    onSaved: (prompt) => calls.push(['saved', prompt]),
  });
  const input = () => parts.keyDialog.querySelector(`#${idFor('key-input')}`);
  return { parts, keyStore, keyFlow, calls, input };
}

test('a saved key is stored for its platform and the flow goes on to what was asked', () => {
  const { parts, keyStore, keyFlow, calls, input } = newKeyFlow();
  keyFlow.ask({ platform: GOOGLE, afterSave: 'session', returnFocus: null });
  assert.equal(keyFlow.isOpen(), true);
  input().value = TYPED_KEY;
  findByText(parts.keyDialog, 'button', 'Save').dispatch('click');
  assert.equal(keyStore.read('google'), TYPED_KEY);
  assert.deepEqual(calls, ['settled', ['saved', { platformId: 'google', afterSave: 'session' }]]);
  assert.equal(keyFlow.isOpen(), false);
});

test('saving with an empty field keeps the stored key', () => {
  const { parts, keyStore, keyFlow, input } = newKeyFlow();
  keyStore.write('google', TYPED_KEY);
  keyFlow.ask({ platform: GOOGLE, afterSave: null, returnFocus: null });
  assert.equal(input().value, '', 'the stored key is never put back in the field');
  findByText(parts.keyDialog, 'button', 'Save').dispatch('click');
  assert.equal(keyStore.read('google'), TYPED_KEY);
});

test('a browser that refuses storage keeps the dialog open with a warning', () => {
  const { parts, keyFlow, calls, input } = newKeyFlow({ refuseWrites: true });
  keyFlow.ask({ platform: GOOGLE, afterSave: 'session', returnFocus: null });
  input().value = TYPED_KEY;
  findByText(parts.keyDialog, 'button', 'Save').dispatch('click');
  assert.equal(keyFlow.isOpen(), true);
  assert.match(parts.keyDialog.querySelector('.warn').textContent, /would not store the key/);
  assert.deepEqual(calls, []);
});

test('deleting removes the key, cancelling changes nothing, and both settle the flow', () => {
  const { parts, keyStore, keyFlow, calls } = newKeyFlow();
  keyStore.write('google', TYPED_KEY);
  keyFlow.ask({ platform: GOOGLE, afterSave: null, returnFocus: null });
  findByText(parts.keyDialog, 'button', 'Cancel').dispatch('click');
  assert.equal(keyStore.read('google'), TYPED_KEY);
  keyFlow.ask({ platform: GOOGLE, afterSave: null, returnFocus: null });
  parts.keyDialog.querySelector('.key-clear').dispatch('click');
  assert.equal(keyStore.read('google'), '');
  assert.deepEqual(calls, ['settled', 'settled']);
  keyFlow.settleIfAsking();
  assert.deepEqual(calls, ['settled', 'settled'], 'nothing to settle when no question is open');
  keyFlow.ask({ platform: GOOGLE, afterSave: null, returnFocus: null });
  keyFlow.settleIfAsking();
  assert.equal(keyFlow.isOpen(), false);
  keyFlow.ask({ platform: GOOGLE, afterSave: null, returnFocus: null });
  keyFlow.close();
  assert.equal(keyFlow.isOpen(), false);
  keyFlow.close();
});

const hostPreset = (id, extra = {}) => ({ id, name: `Host ${id}`, common: { instructions: id }, ...extra });

test('the preset shelf lists built-in presets first, then the host presets it can use', () => {
  const shelf = createPresetShelf({
    translate,
    hasPlatform: (platformId) => platformId === 'google',
    builtInShown: true,
    hostPresets: [hostPreset('mine'), hostPreset('elsewhere', { platformId: 'openai' }), hostPreset('default.agent')],
  });
  const ids = shelf.list().map((preset) => preset.id);
  assert.deepEqual(ids.slice(0, 5), ['default.agent', 'default.quick', 'default.patient', 'default.noisy', 'default.interpreter']);
  assert.deepEqual(ids.slice(5), ['mine'], 'a preset for a platform that is not offered is left out, and a host cannot replace a built-in one');
  assert.equal(shelf.list()[0].name, 'Support agent');
  assert.equal(shelf.chosenId(), null);
  assert.equal(shelf.chosen(), null);
  const withoutBuiltIn = createPresetShelf({ translate, hasPlatform: () => true, builtInShown: false, hostPresets: 'not a list' });
  assert.deepEqual(withoutBuiltIn.list(), []);
});

test('choosing remembers the preset until it is forgotten or taken away', () => {
  const shelf = createPresetShelf({ translate, hasPlatform: () => true, builtInShown: true, hostPresets: [hostPreset('mine')], carriedId: 'mine' });
  assert.equal(shelf.chosenId(), 'mine', 'the choice is carried across a language switch');
  assert.equal(shelf.chosenIsSaved(), true);
  assert.equal(shelf.choose('nothing'), null);
  assert.equal(shelf.chosenId(), 'mine', 'an unknown preset changes nothing');
  assert.equal(shelf.choose('default.quick').name, 'Quick turns');
  assert.equal(shelf.chosenIsSaved(), false, 'a built-in preset cannot be deleted');
  shelf.forget();
  assert.equal(shelf.chosenId(), null);
  assert.equal(shelf.chosenIsSaved(), false);
  shelf.choose('mine');
  shelf.fill([]);
  assert.equal(shelf.chosenId(), null, 'a preset the host removed is no longer chosen');
  assert.equal(shelf.isNaming(), false);
  shelf.setNaming(true);
  assert.equal(shelf.isNaming(), true);
});

test('a preset the host has just saved becomes the chosen one, by its name', () => {
  const shelf = createPresetShelf({ translate, hasPlatform: () => true, builtInShown: true, hostPresets: [] });
  shelf.chooseSaved('Mine');
  assert.equal(shelf.chosenId(), null, 'a host that has not added it yet changes nothing');
  shelf.fill([
    { ...hostPreset('saved.old'), name: 'Mine' },
    { ...hostPreset('saved.new'), name: 'Mine' },
    { ...hostPreset('saved.other'), name: 'Other' },
  ]);
  shelf.chooseSaved('Mine');
  assert.equal(shelf.chosenId(), 'saved.new', 'the newest of that name');
  assert.equal(shelf.chosenIsSaved(), true);
  shelf.chooseSaved('Quick turns');
  assert.equal(shelf.chosenId(), 'saved.new', 'a built-in preset of that name is not the saved one');
});
