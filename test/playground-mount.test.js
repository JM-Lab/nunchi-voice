import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findByText } from './helpers/fake-dom.js';
import { createMemoryStorage, installFakeBrowser, settle, until } from './helpers/fake-browser.js';
import { GOOGLE_KEY, mountForTest } from './helpers/playground-harness.js';

const browser = installFakeBrowser();
const { mountPlayground } = await import('../src/nunchi-voice.js');
const ASSET_BASE = 'https://cdn.example.test/tools/voice/';

browser.route('/v1beta/auth_tokens', () => ({ status: 200, body: { name: 'auth_tokens/mount-test-token-0123456789' } }));

function connectGemini() {
  const socket = browser.sockets.at(-1);
  socket.accept();
  socket.deliver({ setupComplete: {} });
  return socket;
}

test('on a real element it draws inside a shadow root with its own stylesheet, and destroy empties the root', () => {
  const page = mountForTest(browser, mountPlayground, { inShadowRoot: true, assetBaseUrl: ASSET_BASE });
  const shadowRoot = page.outer.shadowRoot;
  assert.equal(shadowRoot.mode, 'open');
  assert.equal(page.outer.children.length, 0, 'nothing is added to the page itself');
  const [stylesheet, scope] = shadowRoot.children;
  assert.equal(stylesheet.tagName, 'LINK');
  assert.equal(stylesheet.getAttribute('rel') ?? stylesheet.rel, 'stylesheet');
  assert.equal(stylesheet.getAttribute('href') ?? stylesheet.href, `${ASSET_BASE}style.css`);
  assert.ok(scope.classList.contains('vap'));
  page.playground.destroy();
  assert.equal(shadowRoot.children.length, 0);
  const again = mountPlayground(page.outer, { assetBaseUrl: ASSET_BASE, localStorage: createMemoryStorage(), sessionStorage: createMemoryStorage() });
  assert.equal(page.outer.shadowRoot, shadowRoot, 'mounting again reuses the same shadow root');
  assert.equal(shadowRoot.children.length, 2);
  again.destroy();
});

test('the button to the usage page is there only when the host says where that page is', () => {
  const usageUrl = '/voice/usage?team=5';
  const withLink = mountForTest(browser, mountPlayground, { usageUrl });
  const link = withLink.part('usage-link');
  assert.deepEqual([link.hidden, link.href, link.target ?? link.getAttribute('target'), link.title], [false, usageUrl, '_blank', 'Usage (new tab)']);
  const byLanguage = mountForTest(browser, mountPlayground, { usageUrl: ({ language, sessionId }) => `/usage/${language}/${sessionId}` });
  assert.equal(byLanguage.part('usage-link').href, '/usage/en/null');
  byLanguage.part('language-toggle').dispatch('click');
  assert.equal(byLanguage.part('usage-link').href, '/usage/ko/null');
  byLanguage.playground.destroy();
  const without = mountForTest(browser, mountPlayground);
  assert.equal(without.part('usage-link').hidden, true);
  withLink.playground.destroy();
  without.playground.destroy();
});

test('every part the guide names is there to be styled from outside', async () => {
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'google' } });
  const guide = readFileSync(new URL('../docs/embedding.md', import.meta.url), 'utf8');
  const partsLine = guide.split('\n').find((line) => line.startsWith('Parts can be styled from outside'));
  const names = [...partsLine.matchAll(/`([a-z-]+)`/g)].map((match) => match[1]);
  assert.equal(names.length, 22);
  const [toTalk, toCompare] = page.part('screen-switch').querySelectorAll('button');
  toCompare.dispatch('click');
  await until(() => page.part('comparison-report'), { what: 'the Compare screen' });
  assert.deepEqual(
    names.filter((name) => !page.part(name)),
    [],
  );
  toTalk.dispatch('click');
  page.part('try-demo').dispatch('click');
  assert.equal(page.isRunning(), true, 'the demo starts without a key');
  page.playground.destroy();
});

test('the field being edited keeps the focus when the settings are drawn again', () => {
  const page = mountForTest(browser, mountPlayground, { inShadowRoot: true, initial: { platformId: 'openai', model: 'gpt-realtime-2.1' } });
  const before = page.field('field-turnDetection');
  before.focus();
  page.choose('field-turnDetection', 'semantic_vad');
  const after = page.field('field-turnDetection');
  assert.notEqual(after, before, 'the settings were drawn again');
  assert.equal(page.host.activeElement, after, 'the same field has the focus');
  assert.ok(page.field('field-eagerness'), 'the fields for the new choice are shown');
  page.part('session-toggle').focus();
  page.choose('field-turnDetection', 'server_vad');
  assert.equal(page.host.activeElement, page.part('session-toggle'), 'a focus outside the settings is left alone');
});

test('a folded group stays folded when the settings are drawn again and when the language changes', () => {
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'openai', model: 'gpt-realtime-2.1' } });
  const group = (name) =>
    page
      .part('settings')
      .querySelectorAll('details')
      .find((section) => section.dataset.group === name);
  assert.equal(group('turn').open, true);
  group('turn').open = false;
  group('turn').dispatch('toggle');
  page.choose('field-turnDetection', 'semantic_vad');
  assert.equal(group('turn').open, false);
  page.part('language-toggle').dispatch('click');
  assert.equal(group('turn').open, false, 'the fold is carried into the other language');
  assert.equal(
    page
      .field('field-turnDetection')
      .querySelectorAll('option')
      .find((option) => option.selected).value,
    'semantic_vad',
  );
});

test('the common pauses and the turn detection of the engine fold apart', () => {
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'openai', model: 'gpt-realtime-2.1' } });
  const turnGroups = () =>
    page
      .part('settings')
      .querySelectorAll('details')
      .filter((section) => section.dataset.group === 'turn');
  const [, engineTurn] = turnGroups();
  engineTurn.open = false;
  engineTurn.dispatch('toggle');
  page.choose('field-turnDetection', 'semantic_vad');
  page.choose('field-turnDetection', 'server_vad');
  assert.deepEqual(
    turnGroups().map((section) => section.open),
    [true, false],
  );
});

test('settings drawn again stay where they were scrolled to', () => {
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'openai', model: 'gpt-realtime-2.1' } });
  const settings = page.part('settings');
  const replaceChildren = settings.replaceChildren.bind(settings);
  settings.replaceChildren = (...children) => {
    replaceChildren(...children);
    settings.scrollTop = 0;
  };
  settings.scrollTop = 520;
  page.choose('field-turnDetection', 'semantic_vad');
  assert.ok(page.field('field-eagerness'), 'the settings were drawn again');
  assert.equal(settings.scrollTop, 520, 'Safari goes back to the top when the content is replaced');
});

test('voice mode without a key asks for the key, then opens and starts by itself', async () => {
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'google' } });
  page.part('conversation').querySelector('.voice-open').dispatch('click');
  assert.equal(page.part('voice-mode').open, false);
  assert.equal(page.part('key-dialog').open, true);
  assert.equal(page.field('key-reason').hidden, false);
  assert.match(page.field('key-reason').textContent, /^Voice mode needs your Google key\./);
  page.typeKey(GOOGLE_KEY);
  assert.equal(page.part('voice-mode').open, true, 'saving the key goes on to voice mode');
  assert.equal(page.isRunning(), true);
  await settle(5);
  const socket = connectGemini();
  await settle(5);
  assert.equal(page.part('voice-mode').querySelector('.voice-status').textContent, 'Listening');

  const [, micToggle, endButton] = page.part('voice-mode').querySelector('.voice-controls').children;
  micToggle.dispatch('click');
  assert.deepEqual(socket.sent.at(-1), { realtimeInput: { audioStreamEnd: true } });
  assert.equal(micToggle.dataset.muted, 'true');
  assert.equal(page.part('mic-toggle').dataset.muted, 'true', 'the workbench button shows the same state');
  endButton.dispatch('click');
  assert.equal(page.part('voice-mode').open, false);
  assert.equal(page.isRunning(), false);
});

test('the key dialog gives the voice mode reason only when voice mode asked for the key', () => {
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'google' } });
  page.part('conversation').querySelector('.voice-open').dispatch('click');
  findByText(page.part('key-dialog'), 'button', 'Cancel').dispatch('click');
  page.pressSession();
  assert.equal(page.part('key-dialog').open, true);
  assert.equal(page.field('key-reason').hidden, true);
  assert.equal(page.field('key-reason').textContent, '');
});

test('a key asked for on one platform starts nothing after the platform changed', async () => {
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'google' } });
  page.pressSession();
  assert.equal(page.part('key-dialog').open, true);
  page.choose('platform', 'openai');
  page.typeKey(GOOGLE_KEY);
  await settle(5);
  assert.equal(page.isRunning(), false);
  assert.equal(page.sessionStorage.getItem('nunchi-voice.key.google'), GOOGLE_KEY, 'the key is kept for the platform it was asked for');
  assert.equal(page.sessionStorage.getItem('nunchi-voice.key.openai'), null);
});

test('while a session runs, the key, the preset, the connection and the history cannot be changed', async () => {
  const saved = [];
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'google' }, onSavePreset: (preset) => saved.push(preset) });
  page.sessionStorage.setItem('nunchi-voice.key.google', GOOGLE_KEY);
  page.pressSession();
  await settle(5);
  connectGemini();
  const promptBefore = page.field('field-instructions').value;
  page.choose('preset', 'default.agent');
  assert.equal(page.field('field-instructions').value, promptBefore, 'a preset is not applied over a running session');
  page.field('key-button').dispatch('click');
  assert.equal(page.part('key-dialog').open, false);
  page.part('connection-switch').querySelectorAll('button')[1].dispatch('click');
  assert.equal(page.localStorage.getItem('nunchi-voice.connection'), null, 'the connection stays as it was');
  assert.equal(page.playground.applySettings({ platformId: 'openai' }), false);
  page.pressSession();
  assert.equal(page.playground.applySettings({ platformId: 'openai' }), true);
  assert.equal(page.playground.applySettings('not a snapshot'), false);
});

test('a chosen preset replaces the whole setup: one without a prompt empties the typed one', () => {
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'google' } });
  page.field('field-instructions').dispatch('input', { target: { value: 'My own prompt' } });
  page.choose('field-language', 'ko');
  page.choose('preset', 'default.agent');
  assert.match(page.field('field-instructions').value, /support agent/i);
  assert.equal(page.field('field-language').value, '');
  page.choose('preset', 'default.quick');
  assert.equal(page.field('field-instructions').value, '');
  assert.equal(page.fromHost.changes.at(-1).common.silenceDurationMs, 400);
  page.playground.destroy();
});

test('a preset needs a name: an empty one saves nothing, and escape leaves the naming', () => {
  const saved = [];
  const page = mountForTest(browser, mountPlayground, { onSavePreset: (preset) => saved.push(preset) });
  const saveButton = () => findByText(page.part('settings'), 'button', 'Save these settings as a preset');
  saveButton().dispatch('click');
  page.field('preset-name').value = '   ';
  page.part('settings').querySelector('form').dispatch('submit');
  assert.deepEqual(saved, []);
  assert.ok(page.field('preset-name'), 'the name is still being asked for');
  page
    .part('settings')
    .querySelector('form')
    .dispatch('keydown', { key: 'Escape', stopPropagation() {} });
  assert.equal(page.field('preset-name'), null);
  saveButton().dispatch('click');
  page.field('preset-name').value = '  Mine  ';
  page.part('settings').querySelector('form').dispatch('submit');
  assert.deepEqual(
    saved.map((preset) => preset.name),
    ['Mine'],
  );
  assert.equal(JSON.stringify(saved).includes('apiKey'), false);
  page.choose('preset', 'no.such.preset');
  assert.equal(page.playground.getSettings().platformId, 'google', 'a preset that is not listed changes nothing');
});

test('escape closes the history and the about panel, but not while a dialog is open', () => {
  const page = mountForTest(browser, mountPlayground);
  const scope = page.host.querySelector('.vap');
  page.part('history-toggle').dispatch('click');
  page.part('about-toggle').dispatch('click');
  assert.equal(page.part('history').hidden, false);
  page.pressSession();
  assert.equal(page.part('key-dialog').open, true);
  scope.dispatch('keydown', { key: 'Escape' });
  assert.equal(page.part('history').hidden, false, 'escape belongs to the dialog while it is open');
  page.part('key-dialog').close();
  scope.dispatch('keydown', { key: 'Enter' });
  assert.equal(page.part('history').hidden, false);
  scope.dispatch('keydown', { key: 'Escape' });
  assert.equal(page.part('history').hidden, true);
  assert.equal(page.part('about').hidden, true);
});

test('a key an earlier version remembered is taken out, also for a platform the host has credentials for', () => {
  const localStorage = createMemoryStorage();
  localStorage.setItem('nunchi-voice.key.google', GOOGLE_KEY);
  localStorage.setItem('nunchi-voice.key.openai', 'sk-left-behind-0123456789');
  const page = mountForTest(browser, mountPlayground, { localStorage, credentials: { openai: { token: 'host-token' } } });
  const kept = (platformId) => [localStorage, page.sessionStorage].map((store) => store.getItem(`nunchi-voice.key.${platformId}`));
  assert.deepEqual(kept('google'), [null, null]);
  assert.deepEqual(kept('openai'), [null, null]);
  page.playground.destroy();
});
