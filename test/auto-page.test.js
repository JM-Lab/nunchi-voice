import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { findByText } from './helpers/fake-dom.js';
import { createMemoryStorage, installFakeBrowser, settle } from './helpers/fake-browser.js';
import { sessionRecord } from './helpers/usage-rows.js';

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
let priceFile = { status: 200, body: { pricesDate: '2027-01-15', prices: { 'gpt-live-1.2': { activePerMinute: 0.04 } } } };
browser.route('/src/prices.json', () => priceFile);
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

test('the page reads the prices beside its script, again when the person comes back, and keeps them when the file is broken', async (context) => {
  const warnings = context.mock.method(console, 'warn', () => {});
  const lastWarning = () => warnings.mock.calls.at(-1)?.arguments[0];
  const priceTable = () => host.descendants().find((node) => node.className === 'hint price-table').textContent;
  const comeBack = async (nextFile) => {
    priceFile = nextFile;
    browser.firePage('focus');
    await settle(5);
  };
  await settle(5);
  assert.match(priceTable(), /2027-01-15/);
  const request = browser.requests.find(({ url }) => url.endsWith('/prices.json'));
  assert.equal(request.url, new URL('../src/prices.json', import.meta.url).href);
  await comeBack({ status: 200, body: { pricesDate: '2027-02-01', prices: { 'gpt-live-1.2': { activePerMinute: 0.03 }, mine: { perMinute: 1 } } } });
  assert.match(priceTable(), /2027-02-01/);
  assert.equal(lastWarning(), 'prices.json: mine: there is no rate called perMinute');
  for (const broken of [
    { status: 404, body: {} },
    { status: 200, body: 'null' },
    { status: 200, body: '{ nothing' },
    { status: 200, body: [] },
  ]) {
    const warningCount = warnings.mock.callCount();
    await comeBack(broken);
    assert.match(priceTable(), /2027-02-01/);
    assert.ok(warnings.mock.callCount() > warningCount);
  }
});

test('the page links to its usage view in the same language, and that view shows the usage in place of the playground', async (context) => {
  const linkOf = (root) => root.descendants().find((node) => node.getAttribute('part') === 'usage-link');
  assert.equal(linkOf(host).href, '?view=usage&lang=ko');
  const { BroadcastChannel: realChannel } = globalThis;
  context.after(() => Object.assign(globalThis, { BroadcastChannel: realChannel }));
  globalThis.BroadcastChannel = class SilentChannel {};
  location.search = linkOf(host).href;
  document.title = 'Nunchi Voice';
  browser.dom.body.replaceChildren();
  await import('../src/auto.js?usage-view');
  await settle();
  const [root] = browser.dom.body.childNodes;
  assert.equal(root.querySelector('h1').textContent, translate('usage.title'));
  assert.equal(document.title, `${translate('usage.title')} · Nunchi Voice`);
  assert.equal(linkOf(root), undefined);
  location.search = '?lang=ko';
  browser.dom.body.replaceChildren(host);
});

test('the addresses of the page and of its usage view lead to a saved session and back', async (context) => {
  const record = sessionRecord({
    startedAt: '2026-12-31T09:00:00.000Z',
    turns: [{ role: 'user', text: 'Hello from before' }],
    notes: ['HTTP 401: bad key'],
    eventNames: ['setupComplete'],
  });
  localStorage.setItem('nunchi-voice.history', JSON.stringify([record]));
  const { BroadcastChannel: realChannel } = globalThis;
  context.after(() => {
    localStorage.removeItem('nunchi-voice.history');
    Object.assign(globalThis, { BroadcastChannel: realChannel });
    location.search = '?lang=ko';
    browser.dom.body.replaceChildren(host);
  });
  globalThis.BroadcastChannel = class SilentChannel {};
  const open = async (search) => {
    location.search = search;
    browser.dom.body.replaceChildren();
    await import(`../src/auto.js?${search}`);
    await settle(5);
    return browser.dom.body.childNodes[0];
  };
  const linkTo = (root, start) => root.querySelectorAll('a').find((link) => (link.href ?? link.getAttribute('href')).startsWith(start));
  const hrefOf = (link) => link.href ?? link.getAttribute('href');
  let address = '';
  globalThis.history = { state: null, replaceState: (state, unused, next) => (address = next) };

  const playground = await open(`?record=${record.id}&lang=ko`);
  assert.match(playground.textContent, /Hello from before/);
  const toUsage = hrefOf(
    linkTo(
      playground.descendants().find((node) => node.getAttribute('part') === 'metrics'),
      '?view=usage',
    ),
  );
  assert.equal(new URLSearchParams(toUsage).get('session'), record.id);

  const usage = await open(toUsage);
  assert.deepEqual(
    usage.querySelectorAll('.log-type').map((name) => name.textContent),
    ['setupComplete'],
  );
  assert.equal(new URLSearchParams(hrefOf(linkTo(usage, '?record='))).get('record'), record.id);
  findByText(usage, 'button', translate('sessions.onlyErrors')).dispatch('click');
  const chosen = Object.fromEntries(new URLSearchParams(address));
  assert.deepEqual([chosen.view, chosen.lang, chosen.errors, chosen.session], ['usage', 'ko', 'only', record.id]);
  assert.equal(findByText(await open(address), 'button', translate('sessions.onlyErrors')).getAttribute('aria-pressed'), 'true', 'a reload keeps the filter');

  assert.match((await open('?record=unknown&lang=ko')).textContent, new RegExp(translate('history.missing')));

  const withoutDemo = await open(`?record=${record.id}&demo=off`);
  const usageWithoutDemo = await open(
    hrefOf(
      linkTo(
        withoutDemo.descendants().find((node) => node.getAttribute('part') === 'metrics'),
        '?view=usage',
      ),
    ),
  );
  assert.equal(new URLSearchParams(hrefOf(linkTo(usageWithoutDemo, '?record='))).get('demo'), 'off', 'a page without the demo stays without it');
});
