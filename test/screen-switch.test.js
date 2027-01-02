import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { createScreenSwitch } from '../src/playground/screen-switch.js';
import { openPlaygroundStorage } from '../src/storage/playground-storage.js';
import { installFakeBrowser, settle, until } from './helpers/fake-browser.js';
import { findByText } from './helpers/fake-dom.js';
import { mountForTest } from './helpers/playground-harness.js';
import { sessionRecord } from './helpers/usage-rows.js';

const browser = installFakeBrowser();
const { mountPlayground } = await import('../src/nunchi-voice.js');
const switchButton = (page, index) => page.part('screen-switch').querySelectorAll('button')[index];
const compareIsShown = (page) => page.part('comparison').querySelector('.compare-head') !== null && !page.part('comparison').hidden;

async function openComparison(page) {
  switchButton(page, 1).dispatch('click');
  await until(() => compareIsShown(page), { what: 'the Compare screen' });
}

async function openUsage(page) {
  switchButton(page, 2).dispatch('click');
  await until(() => page.part('usage').querySelector('.usage-head') !== null, { what: 'the Usage screen' });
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
  assert.deepEqual(
    without
      .part('screen-switch')
      .querySelectorAll('button')
      .map((button) => button.textContent),
    ['Talk', 'Usage'],
  );
  without.playground.destroy();
});

test('Usage opens while a session runs without ending it, and says so on the way back', async () => {
  const page = mountForTest(browser, mountPlayground);
  await settle(5);
  page.chooseDemo();
  page.pressSession();
  await until(() => page.sessionState() === 'ready', { what: 'the demo to connect' });
  await openUsage(page);
  assert.equal(page.part('panels').hidden, true);
  assert.equal(page.isRunning(), true);
  assert.deepEqual([switchButton(page, 0).dataset.live, switchButton(page, 0).title], ['true', 'Talk (a session is running)']);
  assert.equal(switchButton(page, 1).disabled, true);
  const lists = [page.part('conversation').querySelector('.messages'), page.part('event-log').querySelector('.log-rows')];
  for (const list of lists) list.scrollTop = 0;
  switchButton(page, 0).dispatch('click');
  for (const list of lists) assert.ok(list.scrollTop > 0, 'what was said meanwhile is in view');
  assert.deepEqual([switchButton(page, 0).dataset.live, page.part('usage').hidden, page.isRunning()], ['false', true, true]);
  page.pressSession();
  page.playground.destroy();
});

test('without any usage the screen says what will show up there and leads back to Talk', async () => {
  const page = mountForTest(browser, mountPlayground);
  await settle(5);
  await openUsage(page);
  const card = page.part('usage').querySelector('.usage-empty');
  assert.deepEqual([card.querySelector('h2').textContent, card.querySelectorAll('button').length], ['No usage yet', 1]);
  findByText(card, 'button', 'Go to Talk').focus();
  findByText(card, 'button', 'Go to Talk').dispatch('click');
  assert.deepEqual([page.part('usage').hidden, page.part('panels').hidden], [true, false]);
  assert.ok(page.host.getRootNode().activeElement === switchButton(page, 0), 'the keyboard does not stay on a hidden button');
  page.playground.destroy();
});

test('a saved session leads from its cost to its line in Usage and from there back to Talk, also in another language', async () => {
  const startedAt = '2026-12-01T09:00:00.000Z';
  const record = sessionRecord({ startedAt, turns: [{ role: 'user', text: 'Hello from before' }], cost: 0.06, eventNames: ['setupComplete'] });
  const page = mountForTest(browser, mountPlayground, { storagePrefix: 'usage-test' });
  await settle(5);
  await openPlaygroundStorage({ prefix: 'usage-test', hostStorage: page }).history.add(record);
  assert.equal(await page.playground.openRecord(record.id), true);
  page.part('metrics').querySelector('.text-link').dispatch('click');
  const openLine = () => page.part('usage').querySelector('.session-detail');
  await until(() => openLine()?.querySelector('.log-type'), { what: 'the log of the session' });
  page.part('language-toggle').dispatch('click');
  await until(() => openLine()?.querySelector('.log-type'), { what: 'the same session in Korean' });
  const korean = createTranslator('ko');
  const pressInUsage = (key) => findByText(page.part('usage'), 'button', korean(key)).dispatch('click');
  pressInUsage('usage.all');
  switchButton(page, 0).dispatch('click');
  await openUsage(page);
  assert.equal(findByText(page.part('usage'), 'button', korean('usage.all')).getAttribute('aria-pressed'), 'true', 'the chosen period is still there');
  await until(() => openLine()?.querySelector('.log-type'), { what: 'the session that was left open' });
  pressInUsage('sessions.openRecord');
  await until(() => !page.part('panels').hidden, { what: 'the conversation' });
  assert.deepEqual(page.bubbleTexts('user'), ['Hello from before']);
  assert.equal(await page.playground.openRecord('unknown'), false);
  assert.match(page.part('conversation').textContent, new RegExp(korean('history.missing')));
  page.playground.destroy();
});

test('Usage is left out by the host, and when nothing is kept', async () => {
  for (const features of [{ usage: false }, { history: false }]) {
    const page = mountForTest(browser, mountPlayground, { features: { comparison: false, ...features } });
    await settle(5);
    assert.equal(page.part('screen-switch').hidden, true);
    page.playground.destroy();
  }
});

test('a screen that did not load says so, and is loaded again on the next visit', async (context) => {
  const { reportError } = globalThis;
  const reported = [];
  globalThis.reportError = (error) => reported.push(error.message);
  context.after(() => Object.assign(globalThis, { reportError }));
  const scope = browser.dom.element('div');
  const parts = Object.fromEntries(['panels', 'tabs', 'comparison', 'usage', 'screenSwitch'].map((name) => [name, browser.dom.element('section')]));
  scope.append(...Object.values(parts));
  const shown = [];
  const loadComparison = context.mock.fn(async () => ({ show: () => shown.push('comparison'), leave: () => {}, isBusy: () => false }));
  loadComparison.mock.mockImplementationOnce(async () => {
    throw new Error('offline');
  });
  const screens = createScreenSwitch({
    parts: { ...parts, scope },
    translate: createTranslator('en'),
    loaders: { comparison: loadComparison },
    isConversationBusy: () => false,
    onSwitch: () => {},
  });
  await screens.select('comparison');
  assert.match(parts.comparison.textContent, /did not load/);
  assert.deepEqual([reported, shown], [['offline'], []]);
  await screens.select('conversation');
  await screens.select('comparison');
  assert.deepEqual([loadComparison.mock.callCount(), shown], [2, ['comparison']]);
});
