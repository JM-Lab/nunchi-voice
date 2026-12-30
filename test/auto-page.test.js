import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { findByText } from './helpers/fake-dom.js';
import { createMemoryStorage, installFakeBrowser } from './helpers/fake-browser.js';

const browser = installFakeBrowser();
const translate = createTranslator('ko');
const host = browser.dom.element('div');
host.id = 'nunchi-voice';
browser.dom.body.replaceChildren(host);
Object.assign(globalThis, {
  localStorage: createMemoryStorage(),
  sessionStorage: createMemoryStorage(),
  location: { search: '?lang=ko', href: 'http://localhost/tools/nunchi-voice/' },
});
await import('../src/auto.js');

const within = (suffix) => host.descendants().find((node) => node.id.endsWith(`-${suffix}`)) ?? null;
const settings = () => host.descendants().find((node) => node.getAttribute('part') === 'settings');
const presetNames = () =>
  within('preset')
    .querySelectorAll('option')
    .map((option) => option.textContent);

test('without an element of its own the entry fills the page, so one script tag is a whole page', async () => {
  browser.dom.body.replaceChildren();
  await import('../src/auto.js?alone');
  const [root] = browser.dom.body.childNodes;
  assert.equal(root.id, 'nunchi-voice');
  assert.equal(root.style.height, '100dvh');
  assert.ok(root.descendants().some((node) => node.getAttribute('part') === 'session-toggle'));
  browser.dom.body.replaceChildren(host);
});

test('the lang query picks the language of the page', () => {
  const sessionButton = host.descendants().find((node) => node.getAttribute('part') === 'session-toggle');
  assert.equal(sessionButton.textContent, translate('control.addKey'));
  assert.notEqual(sessionButton.textContent, 'Add key');
});

test('the page offers the demo, and its address can take it away', async () => {
  const shownSwitch = (root) => root.descendants().find((node) => node.getAttribute('part') === 'connection-switch');
  assert.equal(shownSwitch(host).hidden, false);
  location.search = '?demo=off';
  browser.dom.body.replaceChildren();
  await import('../src/auto.js?without-demo');
  const [root] = browser.dom.body.childNodes;
  assert.equal(shownSwitch(root).hidden, true);
  let shownAddress = '';
  globalThis.history = { state: null, replaceState: (state, unused, address) => (shownAddress = address) };
  for (const [search, hidden] of [
    ['?code=a&state=b', true],
    ['', false],
    ['?code=a&state=b', false],
  ]) {
    Object.assign(location, { search, href: `http://localhost/${search}` });
    browser.dom.body.replaceChildren();
    await import(`../src/auto.js?demo-${search}-${hidden}`);
    assert.equal(shownSwitch(browser.dom.body.childNodes[0]).hidden, hidden, 'a sign-in to a server, which comes back without the choice, keeps it');
  }
  assert.equal(shownAddress, 'http://localhost/?code=a&state=b&demo=off', 'a reload after the sign-in keeps it too');
  location.search = '?lang=ko';
  browser.dom.body.replaceChildren(host);
});

test('a preset saved on the page is offered at once, chosen, and gone again when deleted', () => {
  findByText(settings(), 'button', translate('preset.save')).dispatch('click');
  within('preset-name').value = 'Kept by the page';
  settings().querySelector('form').dispatch('submit');
  assert.ok(presetNames().includes('Kept by the page'));
  assert.equal(
    within('preset')
      .querySelectorAll('option')
      .find((option) => option.selected).textContent,
    'Kept by the page',
    'the saved preset is the chosen one',
  );
  assert.deepEqual(
    JSON.parse(localStorage.getItem('nunchi-voice.saved-presets')).map((preset) => preset.name),
    ['Kept by the page'],
  );
  findByText(settings(), 'button', translate('preset.delete')).dispatch('click');
  assert.equal(presetNames().includes('Kept by the page'), false);
  assert.deepEqual(JSON.parse(localStorage.getItem('nunchi-voice.saved-presets')), []);
});
