import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { createSetupGuide } from '../src/playground/setup-guide.js';
import { installFakeBrowser, settle } from './helpers/fake-browser.js';

const browser = installFakeBrowser();
const translate = createTranslator('en');
const ADDRESS = 'https://mcp.example.com/mcp';
const NAME = 'io.github.owner/weather';
const FOUND = { name: 'Weather', url: ADDRESS, headerNames: ['X-Api-Key'] };
const PLATFORM = { labelKey: 'platform.openai', keyPageUrl: 'https://example.com/keys' };

function openGuide({ link = { model: null, servers: [{ url: ADDRESS }] }, lookUp = async () => FOUND, connect, hasServers = true, usesRegistry = true } = {}) {
  const container = browser.dom.element('section');
  browser.dom.body.replaceChildren(container);
  const sources = new Map();
  const asked = { connected: [], opened: [], looked: [], started: 0, keys: 0, closed: 0, left: 0 };
  const now = { canSetUp: true, modelLine: 'OpenAI', missingModel: null, platform: PLATFORM, keyState: 'missing' };
  const servers = {
    find: (url) => sources.get(url) ?? null,
    findInRegistry: async (...wanted) => {
      asked.looked.push(wanted);
      return lookUp();
    },
    connect: async (url) => {
      asked.connected.push(url);
      return connect ? connect(url, sources) : Boolean(sources.set(url, { id: `mcp:${url}`, phase: 'ready', toolCount: 2, detail: '' }));
    },
  };
  const guide = createSetupGuide({
    container,
    translate,
    link,
    servers: hasServers ? servers : null,
    usesRegistry,
    registryUrl: 'https://registry.example.com',
    situation: () => now,
    actions: {
      openServer: (server) => asked.opened.push(server),
      askForKey: () => (asked.keys += 1),
      start: () => (asked.started += 1),
      closed: () => (asked.closed += 1),
    },
    onLeave: () => (asked.left += 1),
  });
  guide.render();
  const button = (name) => container.querySelectorAll('button').find((node) => node.getAttribute('part') === `guide-${name}`) ?? null;
  return { guide, container, sources, asked, now, button, press: (name) => button(name).dispatch('click'), primary: () => container.querySelector('.primary') };
}

const failWith = (code) => async () => {
  throw Object.assign(new Error('no'), { code });
};

test('a server of a link is shown with its address and connected only when somebody presses the button', async () => {
  const { container, asked, press, primary, button } = openGuide();
  await settle(5);
  assert.deepEqual(asked.connected, []);
  assert.equal(container.querySelector('.guide-line').textContent, ADDRESS);
  assert.equal(primary(), button('connect-0'));
  press('connect-0');
  assert.ok(container.textContent.includes(translate('guide.connecting')));
  await settle(5);
  assert.deepEqual(asked.connected, [ADDRESS]);
  assert.ok(container.textContent.includes('2 tools for the voice'));
  assert.equal(primary(), button('key'), 'the key is what comes next');
});

test('with a key and its servers connected the guide leads to the start', async () => {
  const { guide, now, asked, press, primary, button } = openGuide();
  press('key');
  assert.equal(asked.keys, 1);
  now.keyState = 'ready';
  guide.render();
  assert.equal(button('key'), null);
  assert.equal(primary(), button('connect-0'));
  assert.ok(button('start').textContent.includes(translate('guide.startWithout')));
  press('connect-0');
  await settle(5);
  assert.equal(primary(), button('start'));
  assert.ok(button('start').textContent.includes(translate('control.start')));
  press('start');
  assert.equal(asked.started, 1);
});

test('the focus goes on to the next thing to do when its button is gone', async () => {
  const { button, press } = openGuide();
  button('connect-0').focus();
  press('connect-0');
  await settle(5);
  assert.equal(button('key').getRootNode().activeElement, button('key'));
});

test('a registry name is looked up, and its title, address and header names are shown before anything is connected', async () => {
  const connect = async (url, sources) => Boolean(sources.set(url, { id: `mcp:${url}`, phase: 'needsSignIn', toolCount: 0, detail: '' }));
  const { guide, container, asked, press } = openGuide({ link: { model: null, servers: [{ registryName: NAME }] }, connect });
  assert.ok(container.textContent.includes(translate('guide.looking')));
  await settle(5);
  assert.deepEqual(asked.looked, [[NAME, { registryUrl: 'https://registry.example.com' }]]);
  assert.deepEqual(asked.connected, []);
  for (const shown of ['Weather', ADDRESS]) assert.ok(container.textContent.includes(shown));
  assert.equal(guide.registryNameOf(ADDRESS), NAME);
  press('connect-0');
  await settle(5);
  assert.ok(container.textContent.includes('X-Api-Key'));
  press('open-0');
  assert.deepEqual(asked.opened, [`mcp:${ADDRESS}`]);
});

test('each reason a registry name leads nowhere is said, and only silence can be tried again', async () => {
  for (const [code, textKey, canRetry] of [
    ['NOT_LISTED', 'guide.notListed', false],
    ['RETIRED', 'guide.retired', false],
    ['NO_ADDRESS', 'guide.noAddress', false],
    ['NO_REGISTRY', 'guide.noRegistry', true],
  ]) {
    const { container, button } = openGuide({ link: { model: null, servers: [{ registryName: NAME }] }, lookUp: failWith(code) });
    await settle(5);
    assert.ok(container.textContent.includes(translate(textKey)), code);
    assert.equal(button('connect-0') !== null, canRetry, code);
  }
});

test('a server that refuses says why, and can be looked into or tried again', async () => {
  const detail = 'This server does not allow browsers.';
  const connect = async (url, sources) => Boolean(sources.set(url, { id: 'failed', phase: 'failed', toolCount: 0, detail }));
  const { container, asked, now, guide, press, button } = openGuide({ connect });
  press('connect-0');
  await settle(5);
  assert.ok(container.textContent.includes(detail));
  press('open-0');
  assert.deepEqual(asked.opened, ['failed']);
  press('connect-0');
  await settle(5);
  assert.equal(asked.connected.length, 2);
  now.keyState = 'ready';
  guide.render();
  assert.ok(button('start').textContent.includes(translate('guide.startWithout')));
});

test('a server that waits for a press in the server window opens that window', async () => {
  const { asked, press, button } = openGuide({ connect: async () => false });
  press('connect-0');
  await settle(5);
  assert.deepEqual(asked.opened, [ADDRESS]);
  assert.ok(button('connect-0'));
});

test('a server window that does not load can be tried again', async () => {
  const { asked, container, press } = openGuide({ connect: failWith('NO_INSPECTOR') });
  press('connect-0');
  await settle(5);
  assert.ok(container.textContent.includes(translate('mcp.loadFailed')));
  press('connect-0');
  assert.equal(asked.connected.length, 2);
  assert.deepEqual(asked.opened, []);
});

test('a page that takes no servers, or no registry, asks neither', async () => {
  for (const options of [{ hasServers: false }, { usesRegistry: false, link: { model: null, servers: [{ registryName: NAME }] } }]) {
    const { container, asked, button } = openGuide(options);
    await settle(5);
    assert.ok(container.textContent.includes(translate('guide.turnedOff')));
    assert.equal(button('connect-0'), null);
    assert.deepEqual(asked.looked, []);
  }
});

test('a page without a key of its own, or without the server an engine needs, says so', () => {
  const { guide, container, now } = openGuide();
  for (const [keyState, text] of [
    ['noHostKey', translate('error.noHostKey', { platform: translate('platform.openai') })],
    ['needsServer', translate('guide.needsHostServer')],
  ]) {
    now.keyState = keyState;
    guide.render();
    assert.ok(container.textContent.includes(text), keyState);
  }
});

test('the guide hides while a session runs, leaves for good when it is closed, and is never there without a link', () => {
  const { guide, container, now, asked } = openGuide();
  now.canSetUp = false;
  guide.render();
  assert.equal(container.hidden, true);
  now.canSetUp = true;
  guide.render();
  assert.equal(container.hidden, false);
  container.querySelector('button').dispatch('click');
  assert.equal(container.hidden, true);
  assert.deepEqual([asked.closed, asked.left, guide.isShown()], [1, 1, false]);
  const unused = openGuide({ link: null });
  assert.equal(unused.container.hidden, true);
});
