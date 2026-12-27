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
