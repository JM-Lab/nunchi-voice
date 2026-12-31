import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { installFakeBrowser, settle, until } from './helpers/fake-browser.js';
import { findByText } from './helpers/fake-dom.js';
import { mountForTest } from './helpers/playground-harness.js';

const browser = installFakeBrowser();
const { mountPlayground } = await import('../src/nunchi-voice.js');
const switchButton = (page, index) => page.part('screen-switch').querySelectorAll('button')[index];
const compareIsShown = (page) => page.part('comparison').querySelector('.compare-head') !== null && !page.part('comparison').hidden;

async function openComparison(page) {
  switchButton(page, 1).dispatch('click');
  await until(() => compareIsShown(page), { what: 'the Compare screen' });
}

async function addProfile(page) {
  findByText(page.part('comparison'), 'button', 'Add profile').dispatch('click');
  page.part('profile-dialog').querySelector('form').dispatch('submit');
  await settle(5);
}

test('Compare opens in place of Talk, starts from its settings, and hands a profile back to it', async () => {
  const page = mountForTest(browser, mountPlayground);
  await settle(5);
  assert.equal(page.part('panels').hidden, false);
  page.choose('platform', 'openai');
  page.choose('model', 'gpt-live-1.2');
  await openComparison(page);
  assert.equal(page.part('panels').hidden, true);
  await addProfile(page);
  assert.equal(page.part('comparison').querySelector('h3').textContent, 'gpt-live-1.2');
  switchButton(page, 0).dispatch('click');
  page.choose('platform', 'google');
  switchButton(page, 1).dispatch('click');
  await settle(5);
  findByText(page.part('comparison'), 'button', 'Open gpt-live-1.2 in Talk').dispatch('click');
  assert.equal(page.part('comparison').hidden, true);
  assert.equal(page.playground.getSettings().model, 'gpt-live-1.2');
  assert.equal(page.fromHost.changes.at(-1).model, 'gpt-live-1.2');
  page.playground.destroy();
});

test('a saved session cannot be opened over a comparison that is being answered', async () => {
  const page = mountForTest(browser, mountPlayground);
  await settle(5);
  page.chooseDemo();
  page.pressSession();
  await until(() => page.sessionState() === 'ready', { what: 'the demo to connect' });
  page.say('Hello');
  await until(() => page.bubbles('user') > 0, { what: 'the message' });
  page.pressSession();
  await until(() => !page.isRunning(), { what: 'the demo to end' });
  await openComparison(page);
  await addProfile(page);
  page.part('history-toggle').dispatch('click');
  const savedSession = () => page.part('history').querySelector('.record-open');
  await until(savedSession, { what: 'the saved session' });
  assert.equal(savedSession().disabled, false);
  const composer = page.part('comparison').querySelector('form');
  composer.querySelector('input').value = 'Are you open?';
  composer.querySelector('input').dispatch('input');
  composer.dispatch('submit');
  await until(() => savedSession().disabled, { what: 'the saved session to be locked' });
  assert.equal(await page.playground.openRecord('any'), false);
  assert.equal(compareIsShown(page), true);
  page.playground.destroy();
});

test('Compare waits for a running session, stays through a language change, and a host can leave it out', async () => {
  const page = mountForTest(browser, mountPlayground);
  await settle(5);
  page.chooseDemo();
  page.pressSession();
  assert.equal(switchButton(page, 1).disabled, true);
  switchButton(page, 1).dispatch('click');
  assert.equal(page.part('comparison').hidden, true);
  page.pressSession();
  await until(() => !page.isRunning(), { what: 'the demo to end' });
  await openComparison(page);
  await addProfile(page);
  page.part('language-toggle').dispatch('click');
  await until(() => compareIsShown(page), { what: 'the Compare screen in Korean' });
  assert.ok(page.part('comparison').textContent.includes(createTranslator('ko')('compare.addProfile')));
  assert.equal(page.part('comparison').querySelectorAll('h3').length, 1);
  page.playground.destroy();

  const without = mountForTest(browser, mountPlayground, { features: { comparison: false } });
  await settle(5);
  assert.equal(without.part('screen-switch').hidden, true);
  without.playground.destroy();
});
