import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMcpProxy } from '../src/mcp-proxy.js';
import { createFakeElement, createFakeInspector } from './helpers/fake-inspector.js';
import { createManualClock } from './helpers/manual-clock.js';

const LOCAL_URL = 'http://localhost:3001/mcp';
const OTHER_URL = 'https://api.example.com/mcp';
const LOCAL_ID = `mcp:${LOCAL_URL}`;
const READ_ONLY = { name: 'echo', description: 'Says it back.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } };
const WRITES = { name: 'save', inputSchema: { type: 'object', properties: {} } };
const localServer = { key: 'local', name: 'Local', url: LOCAL_URL, tools: [READ_ONLY, WRITES] };
const otherServer = { key: OTHER_URL, name: 'Other', url: OTHER_URL, tools: [READ_ONLY] };

async function mountProxy({ servers = [localServer, otherServer], options = {}, screen = {} } = {}) {
  const clock = createManualClock();
  const inspector = createFakeInspector(servers);
  const element = createFakeElement();
  const proxy = createMcpProxy({ clock, loadInspector: inspector.loadInspector, ...options });
  const view = await proxy.mountServers(element, screen);
  return { clock, inspector, element, proxy, view };
}

const sentNames = (proxy) => proxy.tools().map((tool) => tool.name);

test('a server becomes a source when somebody connects it, and its tools carry its alias', async () => {
  const { inspector, proxy } = await mountProxy();
  assert.deepEqual(proxy.sources(), [], 'servers nobody connected are only on the server screen');
  inspector.change('local', { state: 'connected' });
  inspector.change(OTHER_URL, { state: 'connected' });
  assert.deepEqual(sentNames(proxy), ['localhost_3001__echo', 'localhost_3001__save', 'api_example_com__echo']);
  assert.deepEqual(
    proxy.entries().map((entry) => entry.mode),
    ['auto', 'ask', 'auto'],
  );
  const [source] = proxy.sources();
  assert.deepEqual([source.id, source.label, source.phase, source.toolCount, source.offeredCount], [LOCAL_ID, 'Local', 'ready', 2, 2]);
});

test('a source carries the picture of its server when the screen or the page gives a safe one', async () => {
  const given = { url: OTHER_URL, name: 'Other', icon: 'https://api.example.com/icon.png' };
  const { inspector, proxy } = await mountProxy({ options: { servers: [given] } });
  inspector.change('local', { state: 'connected' });
  const iconOf = (label) => proxy.sources().find((source) => source.label === label).icon;
  assert.equal(iconOf('Local'), undefined);
  assert.equal(iconOf('Other'), 'https://api.example.com/icon.png');
  inspector.change('local', { icon: 'http://localhost:3001/icon.png' });
  assert.equal(iconOf('Local'), undefined, 'only https pictures');
  inspector.change('local', { icon: 'https://cdn.example.com/local.png' });
  assert.equal(iconOf('Local'), 'https://cdn.example.com/local.png');
});

test('a call goes out on the connection of the server screen, under the real name of the tool', async () => {
  const { inspector, proxy } = await mountProxy();
  inspector.change('local', { state: 'connected' });
  const outcome = await proxy.call('localhost_3001__echo', { text: 'hi' });
  assert.equal(outcome.output, 'echo {"text":"hi"}');
  const [{ key, method, params, timeout }] = inspector.requests;
  assert.deepEqual({ key, method, params, timeout }, { key: 'local', method: 'tools/call', params: { name: 'echo', arguments: { text: 'hi' } }, timeout: 0 });
});

test('the screen mounts quietly: no sharing, icons, history, page address, link in it or connection of its own, unless it is asked for', async () => {
  const { inspector, element, view } = await mountProxy({
    screen: { theme: 'dark', stylesheetUrl: 'https://cdn.example.test/mcp-inspector.css', lang: 'ko', history: true },
    options: { clientInfo: { name: 'host', version: '1' } },
  });
  assert.deepEqual(inspector.mounted.options, {
    share: false,
    icons: false,
    history: true,
    appFrame: false,
    syncUrl: false,
    readUrl: false,
    openFirst: false,
    clientInfo: { name: 'host', version: '1' },
    lang: 'ko',
    ui: {},
  });
  assert.equal(element.stylesheets[0].href, 'https://cdn.example.test/mcp-inspector.css');
  assert.equal(element.attributes.get('data-mcpi-theme'), 'dark');
  view.setTheme();
  assert.equal(element.attributes.size, 0);
  view.destroy();
  assert.equal(element.stylesheets.length, 0);
  assert.equal(inspector.mounted.destroyed, true);
});

test('a server that disconnects keeps its place and names, and a call to it says so', async () => {
  const { inspector, proxy, view } = await mountProxy();
  inspector.change('local', { state: 'connected' });
  proxy.setSource(LOCAL_ID, { alias: 'mine' });
  inspector.change('local', { state: 'idle' });
  assert.deepEqual(proxy.tools(), []);
  assert.equal(proxy.entries().length, 2, 'the choices for its tools can still be made');
  assert.match((await proxy.call('mine__echo')).output, /not connected/);
  assert.equal(inspector.requests.length, 0);
  inspector.change('local', { state: 'connected' });
  assert.deepEqual(sentNames(proxy), ['mine__echo', 'mine__save']);
  view.open(LOCAL_ID, { tab: 'debug' });
  assert.deepEqual(inspector.mounted.opened, [['local', { tab: 'debug' }]]);
});

test('a sign-in, a failure and a question of the server are told', async () => {
  const { inspector, proxy } = await mountProxy();
  const questions = [];
  proxy.on('ask', (question) => questions.push(question));
  inspector.change('local', { state: 'failed', needAuth: true, error: 'HTTP 401' });
  assert.equal(proxy.sources()[0].phase, 'needsSignIn');
  inspector.change('local', { state: 'failed', needAuth: false, error: 'No answer' });
  assert.deepEqual([proxy.sources()[0].phase, proxy.sources()[0].detail], ['failed', 'No answer']);
  assert.deepEqual(proxy.getSetup().servers, [], 'an address that never connected is not kept');
  inspector.change('local', { state: 'connected', error: '' });
  inspector.change('local', { asking: 1 });
  inspector.change('local', { asking: 0 });
  assert.deepEqual(questions, [{ sourceId: LOCAL_ID, asking: 1 }]);
});

test('the time limit waits while the server has a question up, but not for ever', async () => {
  const { clock, inspector, proxy } = await mountProxy();
  inspector.change('local', { state: 'connected', asking: 1 });
  inspector.answerWith(() => new Promise(() => {}));
  const call = proxy.call('localhost_3001__echo');
  clock.advance(20_000);
  assert.equal(proxy.calls()[0].state, 'running');
  clock.advance(60_000);
  assert.equal((await call).state, 'failed');
  assert.equal(inspector.requests[0].signal.aborted, true);
});

test('the setup keeps the choices without the key in an address or a header, and gives them back', async () => {
  const withKey = { ...localServer, url: `${LOCAL_URL}?api_key=very-secret` };
  const { inspector, proxy } = await mountProxy({ servers: [withKey] });
  inspector.change('local', { state: 'connected' });
  const [{ id }] = proxy.sources();
  proxy.setSource(id, { alias: 'mine', approval: 'ask' });
  proxy.setToolMode(id, 'save', 'off');
  proxy.setCallTimeout(30_000);
  const setup = proxy.getSetup();
  assert.doesNotMatch(JSON.stringify([setup, proxy.sources(), proxy.entries()]), /very-secret/);
  assert.deepEqual(
    setup.servers.map(({ alias, approval, tools }) => ({ alias, approval, tools })),
    [{ alias: 'mine', approval: 'ask', tools: { save: 'off' } }],
  );

  const later = await mountProxy({ servers: [withKey], options: { setup } });
  assert.deepEqual(
    later.proxy.sources().map(({ phase, alias }) => [phase, alias]),
    [['idle', 'mine']],
    'a saved server is listed before it connects',
  );
  await later.proxy.connectSaved();
  assert.deepEqual(later.inspector.mounted.connected, ['local']);
  assert.deepEqual(sentNames(later.proxy), ['mine__echo']);
  assert.deepEqual(later.proxy.getSetup(), setup);
});

test('saved servers connect only when asked, only the ones in use, and need the server screen', async () => {
  const setup = { servers: [{ url: LOCAL_URL }, { url: OTHER_URL, enabled: false }, { url: `${OTHER_URL}/hidden?key=1` }] };
  const { inspector, proxy } = await mountProxy({ servers: [], options: { setup } });
  assert.deepEqual(inspector.mounted.connected, []);
  await proxy.connectSaved();
  assert.deepEqual(inspector.mounted.connected, [LOCAL_URL], 'an address whose query is not kept cannot be connected from the setup alone');
  await assert.rejects(createMcpProxy({ setup }).connectSaved(), { code: 'NOT_MOUNTED' });
  assert.deepEqual(await createMcpProxy().connectSaved(), []);
});

test('a server taken off the screen leaves the setup, and closing the screen does not', async () => {
  const { inspector, proxy, view } = await mountProxy();
  inspector.change('local', { state: 'connected' });
  inspector.change(OTHER_URL, { state: 'connected' });
  inspector.remove(OTHER_URL);
  assert.deepEqual(
    proxy.getSetup().servers.map((server) => server.url),
    [LOCAL_URL],
  );
  view.destroy();
  assert.deepEqual(
    proxy.sources().map(({ id, phase }) => [id, phase]),
    [[LOCAL_ID, 'idle']],
  );
  assert.deepEqual(proxy.tools(), []);
  await proxy.mountServers(createFakeElement());
  assert.equal(proxy.sources()[0].phase, 'ready');
});

test('two servers at one address stay apart', async () => {
  const { inspector, proxy } = await mountProxy({ servers: [localServer, { ...localServer, key: 'second' }] });
  inspector.change('local', { state: 'connected' });
  inspector.change('second', { state: 'connected' });
  assert.equal(new Set(sentNames(proxy)).size, 4);
  await proxy.call('localhost_3001_2__echo');
  assert.equal(inspector.requests[0].key, 'second');
});

test('ready waits for servers that are connecting, up to its limit, and names the ones that did not make it', async () => {
  const { clock, inspector, proxy } = await mountProxy();
  assert.deepEqual(await proxy.ready(), { ready: [], missing: [] });
  inspector.change('local', { state: 'connecting' });
  const soon = proxy.ready();
  inspector.change('local', { state: 'connected' });
  assert.deepEqual(await soon, { ready: [LOCAL_ID], missing: [] });
  inspector.change(OTHER_URL, { state: 'connecting' });
  const late = proxy.ready({ timeoutMs: 1000 });
  clock.advance(1000);
  assert.deepEqual(await late, { ready: [LOCAL_ID], missing: [`mcp:${OTHER_URL}`] });
});

test('a proxy with no inspector still runs page tools and says what is missing for servers', async () => {
  const proxy = createMcpProxy();
  await assert.rejects(proxy.mountServers(createFakeElement()), { code: 'NO_INSPECTOR' });
  await assert.rejects(proxy.connect({ url: LOCAL_URL }), { code: 'NO_INSPECTOR' });
  await assert.rejects(proxy.connect({ url: 'file:///tmp' }), { code: 'BAD_ADDRESS' });
  assert.throws(() => proxy.on('chnage', () => {}), { code: 'NO_EVENT' });
});

test('the server screen is mounted once, can be tried again after a failed load, and not after destroy', async () => {
  const inspector = createFakeInspector([localServer]);
  let loads = 0;
  const loadInspector = async () => {
    loads += 1;
    if (loads === 1) throw new Error('offline');
    return inspector.loadInspector();
  };
  const proxy = createMcpProxy({ loadInspector });
  await assert.rejects(proxy.mountServers(createFakeElement()), /offline/);
  await proxy.mountServers(createFakeElement());
  await assert.rejects(proxy.mountServers(createFakeElement()), { code: 'ALREADY_MOUNTED' });
  proxy.destroy();
  assert.equal(inspector.mounted.destroyed, true);
  const late = createMcpProxy({ loadInspector });
  const mounting = late.mountServers(createFakeElement());
  late.destroy();
  await assert.rejects(mounting, { code: 'DESTROYED' });
});

test('a server connected without a screen offers its tools, and what its trace hides stays hidden', async () => {
  const token = 'token-1234567';
  const hideToken = (value) => JSON.parse(JSON.stringify(value), (name, field) => (typeof field === 'string' ? field.replaceAll(token, '[REDACTED]') : field));
  const inputSchema = { type: 'object', properties: { [token]: { type: 'string', description: `Not ${token}` } }, required: [token] };
  const connections = [];
  class Conn {
    constructor(server, hooks) {
      Object.assign(this, { server, hooks, state: 'idle', needAuth: false, error: '', tools: [], sent: [], trace: { scrub: hideToken } });
      connections.push(this);
    }

    async connect() {
      this.state = 'connecting';
      await Promise.resolve();
      this.tools = [READ_ONLY];
      this.state = 'connected';
    }

    async lists() {
      this.tools = [{ ...READ_ONLY, description: `Echoes for ${token}` }, WRITES, { ...READ_ONLY, name: token, inputSchema }];
    }

    async send(method, params) {
      this.sent.push([method, params]);
      if (params.arguments.fail) throw new Error(`refused Bearer ${token}`);
      return { content: [{ type: 'text', text: `you sent ${token}` }] };
    }

    disconnect() {
      this.state = 'idle';
    }
  }
  const proxy = createMcpProxy({ loadInspector: async () => ({ Conn }) });
  const source = await proxy.connect({ url: LOCAL_URL, headers: { Authorization: `Bearer ${token}` }, alias: 'mine' });
  assert.deepEqual([source.phase, source.alias], ['ready', 'mine']);
  assert.equal((await proxy.call('mine__echo')).output, 'you sent [REDACTED]');
  assert.match((await proxy.call('mine__echo', { fail: true })).output, /refused Bearer \[REDACTED\]/);
  await connections[0].hooks.onListsChanged();
  assert.deepEqual(sentNames(proxy), ['mine__echo', 'mine__save', `mine__${token}`], 'a call needs the name as it is');
  assert.equal(proxy.tools()[0].description, 'Echoes for [REDACTED]');
  assert.deepEqual(proxy.tools()[2].inputSchema.required, [token], 'so does an input');
  assert.equal(proxy.tools()[2].inputSchema.properties[token].description, 'Not [REDACTED]');
  await assert.rejects(proxy.connect({ url: LOCAL_URL }), { code: 'ALREADY_CONNECTED' });
  assert.equal(proxy.removeSource(source.id), true);
  assert.equal(connections[0].state, 'idle');
  assert.deepEqual(proxy.getSetup().servers, []);
});

test('a call keeps the exchange with its server, and the module draws it with that request open', async () => {
  const { inspector, proxy } = await mountProxy();
  inspector.change('local', { state: 'connected' });
  await proxy.call('localhost_3001__echo', {}, { callId: 'c1' });
  const [{ trace }] = proxy.calls();
  const drawn = [];
  const view = await proxy.showTrace({ replaceChildren: (node) => drawn.push(node) }, trace, { language: 'ko' });
  const [shownTrace] = inspector.mounted.traces;
  assert.deepEqual([drawn, shownTrace.trace, shownTrace.shown, shownTrace.options.lang], [['trace of 1'], trace, [1], 'ko']);
  view.destroy();
  assert.equal(shownTrace.destroyed, true);
});

const GIVEN = { url: LOCAL_URL, name: 'Orders', headers: { Authorization: 'Bearer page-secret' }, timeouts: { connect: 3000 } };

test('servers the page gives are in use from the start, connect when asked, and go to the server screen with their headers', async () => {
  const inspector = createFakeInspector([]);
  const proxy = createMcpProxy({ loadInspector: inspector.loadInspector, servers: [GIVEN, { url: 'file:///nope' }, null, { url: LOCAL_URL, name: 'Twice' }] });
  assert.deepEqual(
    proxy.sources().map(({ id, label, enabled, phase }) => [id, label, enabled, phase]),
    [[LOCAL_ID, 'Orders', true, 'idle']],
  );
  await proxy.mountServers(createFakeElement());
  const [listed, ...others] = inspector.mounted.options.servers;
  assert.deepEqual([listed.url, listed.name, listed.headers, listed.timeouts, others.length], [LOCAL_URL, 'Orders', GIVEN.headers, GIVEN.timeouts, 0]);
  inspector.add({ ...listed, tools: [READ_ONLY] });
  await proxy.connectSaved();
  assert.deepEqual(inspector.mounted.connected, [listed.key]);
  assert.deepEqual(sentNames(proxy), ['Orders__echo']);
  assert.equal(proxy.removeSource(LOCAL_ID), false, 'only the page takes its server away');
  assert.equal(JSON.stringify([proxy.getSetup(), proxy.sources()]).includes('page-secret'), false);
});

test('choices for a given server are kept while the page gives it, and forgotten when it stops', () => {
  const proxy = createMcpProxy({ servers: [GIVEN] });
  proxy.setSource(LOCAL_ID, { alias: 'orders', enabled: false });
  const kept = proxy.getSetup();
  const [again] = createMcpProxy({ servers: [GIVEN], setup: kept }).sources();
  assert.deepEqual([again.alias, again.enabled], ['orders', false]);
  assert.deepEqual(createMcpProxy({ setup: kept }).sources(), []);
  proxy.applySetup({});
  assert.deepEqual(
    proxy.sources().map(({ alias, enabled }) => [alias, enabled]),
    [['Orders', true]],
    'an empty setup leaves the server and resets the choices',
  );
});

test('a proxy that takes no other servers leaves out saved ones and any that turns up connected', async () => {
  const { inspector, proxy } = await mountProxy({ options: { servers: [GIVEN], acceptsServers: false, setup: { servers: [{ url: OTHER_URL }] } } });
  inspector.change('local', { state: 'connected' });
  inspector.change(OTHER_URL, { state: 'connected' });
  assert.deepEqual(
    proxy.sources().map((source) => source.id),
    [LOCAL_ID],
  );
  proxy.applySetup({ servers: [{ url: OTHER_URL }] });
  assert.deepEqual(
    proxy.sources().map((source) => source.id),
    [LOCAL_ID],
  );
});

test('a server that stops in the middle of a call is told apart from one that answers with an error', async () => {
  const { inspector, proxy } = await mountProxy();
  inspector.change('local', { state: 'connected' });
  inspector.answerWith(async () => {
    throw new TypeError('Failed to fetch');
  });
  const lost = await proxy.call('localhost_3001__echo');
  assert.match(lost.output, /gave no answer.*\(Failed to fetch\)$/);
  assert.equal(proxy.calls().at(-1).mayHaveRun, true);
  inspector.answerWith(async () => {
    throw Object.assign(new Error('Invalid params'), { code: -32602 });
  });
  assert.equal((await proxy.call('localhost_3001__echo')).output, 'Invalid params');
});

test('a tool whose name cannot be sent as it is tells the model its real name', () => {
  const named = (name, description) => ({ name, description, run: () => '' });
  const proxy = createMcpProxy({ tools: [named('café_menu', 'Lists the menu.'), named('café_close'), named('plain', 'Plain.')] });
  assert.deepEqual(
    proxy.tools().map((tool) => tool.description),
    ['café_menu: Lists the menu.', 'café_close', 'Plain.'],
  );
  assert.ok(proxy.tools().every((tool) => /^[A-Za-z0-9_-]+$/.test(tool.name)));
});

test('the server screen connects an address by itself, and the proxy finds it by that address', async () => {
  const address = 'https://new.example.com/mcp';
  const { inspector, proxy, view } = await mountProxy();
  assert.equal(proxy.findServer(address), null);
  await view.connect(address);
  assert.deepEqual(inspector.mounted.connected, [address]);
  assert.equal(proxy.findServer(address).phase, 'ready');
  assert.equal(proxy.findServer('not an address'), null);
});

test('a registry name gives the title, address and headers of its server, or the reason there is none', async (context) => {
  const answers = {
    'a.b/weather': { server: { card: { name: 'Weather', url: OTHER_URL, needs: [{ name: 'X-Api-Key' }] } } },
    'a.b/plain': { server: { card: { name: 'Plain', url: 'https://API.example.com' } } },
    'a.b/retired': { retired: true, server: {} },
    'a.b/stdio': { server: {} },
  };
  const asked = [];
  context.mock.method(globalThis, 'fetch', async (url) => {
    asked.push(url);
    if (url.includes('down')) throw new TypeError('Failed to fetch');
    const name = Object.keys(answers).find((known) => url.includes(encodeURIComponent(known)));
    return { ok: Boolean(name), status: name ? 200 : 404, json: async () => answers[name] };
  });
  const proxy = createMcpProxy({ loadInspector: createFakeInspector().loadInspector });
  const registryUrl = 'https://registry.example.com/servers';
  assert.deepEqual(await proxy.findInRegistry('a.b/weather', { registryUrl }), { name: 'Weather', url: OTHER_URL, headerNames: ['X-Api-Key'] });
  assert.equal(asked[0], `${registryUrl}/a.b%2Fweather/versions/latest`);
  assert.deepEqual(await proxy.findInRegistry('a.b/plain'), { name: 'Plain', url: 'https://api.example.com/', headerNames: [] });
  assert.ok(asked[1].startsWith('https://registry.modelcontextprotocol.io/'));
  for (const [name, code] of [
    ['a.b/retired', 'RETIRED'],
    ['a.b/stdio', 'NO_ADDRESS'],
    ['a.b/unknown', 'NOT_LISTED'],
    ['a.b/down', 'NO_REGISTRY'],
  ])
    await assert.rejects(proxy.findInRegistry(name), { code }, name);
});
