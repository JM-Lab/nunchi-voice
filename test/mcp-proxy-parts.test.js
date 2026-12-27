import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeAddress } from '../src/mcp-proxy/address.js';
import { DEFAULT_NAME_RULE, aliasFromAddress, assignSentNames, cleanAlias } from '../src/mcp-proxy/names.js';
import { defaultModeOf } from '../src/mcp-proxy/policy.js';
import { toModelResult } from '../src/mcp-proxy/results.js';
import { readSetup, writeSetup } from '../src/mcp-proxy/setup.js';
import { readTools } from '../src/mcp-proxy/tools.js';

const LIMIT = 100;
const serverTool = (sourceId, alias, toolName) => ({ sourceId, alias, toolName });

test('an alias is made from the host, starts with a letter and holds no double underscore', () => {
  assert.equal(aliasFromAddress('http://localhost:3001/mcp'), 'localhost_3001');
  assert.equal(aliasFromAddress('https://api.example.com/mcp'), 'api_example_com');
  assert.equal(aliasFromAddress('http://127.0.0.1:8080/'), 'mcp_127_0_0_1_8080');
  assert.equal(aliasFromAddress('http://[::1]:8080/'), 'mcp_1_8080');
  assert.equal(cleanAlias('__my  server__'), 'my_server');
  assert.equal(cleanAlias('!!!'), '');
});

test('every sent name fits the rule and no two are the same', () => {
  const names = assignSentNames([
    serverTool('one', 'local', 'read.file'),
    serverTool('one', 'local', 'read_file'),
    serverTool('one', 'local', 'x'.repeat(90)),
    serverTool('one', 'local', `${'x'.repeat(89)}y`),
    serverTool('page', '', 'local__read_file'),
    serverTool('page', '', 'get_time'),
  ]);
  assert.equal(names[1], 'local__read_file', 'a name that needed no change keeps it');
  assert.match(names[0], /^local__read_file_[0-9a-z]+$/);
  assert.equal(names[5], 'get_time', 'page tools have no prefix');
  assert.equal(new Set(names).size, names.length);
  for (const name of names) assert.match(name, /^[A-Za-z0-9_-]{1,64}$/);
  assert.equal(DEFAULT_NAME_RULE.maxLength, 64);
});

test('a sent name has no run of underscores for a model to miscount, whatever letters the tool uses', () => {
  const orders = '\uC8FC\uBB38_\uC870\uD68C';
  const [lookup, cancel, menu, page] = assignSentNames([
    serverTool('one', 'shop', orders),
    serverTool('one', 'shop', '\uC8FC\uBB38_\uCDE8\uC18C'),
    serverTool('one', 'shop', 'caf\u00e9 (menu)'),
    serverTool('page', '', orders),
  ]);
  for (const name of [lookup, cancel]) assert.match(name, /^shop__tool_[0-9a-z]+$/);
  assert.notEqual(lookup, cancel);
  assert.equal(menu, 'shop__caf_menu');
  assert.match(page, /^tool_[0-9a-z]+$/);
});

test('a tool list from outside is read again: bad items, repeats and tools hidden from the model are left out', () => {
  const tools = readTools([
    {
      name: 'good',
      title: 'Good',
      description: 'Does good.',
      inputSchema: { type: 'object', properties: { city: { type: 'string' } } },
      annotations: { readOnlyHint: true, destructiveHint: 'yes' },
      secret: 1,
    },
    { name: 'good', description: 'again' },
    { name: 'no-schema', inputSchema: { type: 'string' } },
    { name: 'for-the-screen', _meta: { ui: { visibility: ['app'] } } },
    { name: 7 },
    null,
  ]);
  assert.deepEqual(tools, [
    {
      name: 'good',
      title: 'Good',
      description: 'Does good.',
      inputSchema: { type: 'object', properties: { city: { type: 'string' } } },
      annotations: { readOnlyHint: true },
    },
    { name: 'no-schema', description: '', inputSchema: { type: 'object', properties: {} }, annotations: {} },
  ]);
  assert.deepEqual(readTools('nothing'), []);
});

test('only a tool that says it is read-only runs without asking, and a choice for the tool wins over the server', () => {
  const readOnly = { annotations: { readOnlyHint: true } };
  const unknown = { annotations: {} };
  assert.equal(defaultModeOf({ tool: readOnly, sourceApproval: 'hint' }), 'auto');
  assert.equal(defaultModeOf({ tool: unknown, sourceApproval: 'hint' }), 'ask');
  assert.equal(defaultModeOf({ tool: readOnly, sourceApproval: 'ask' }), 'ask');
  assert.equal(defaultModeOf({ tool: unknown, sourceApproval: 'auto' }), 'auto');
  assert.equal(defaultModeOf({ tool: unknown, toolApproval: 'ask', sourceApproval: 'auto' }), 'ask');
});

test('a tool result becomes one value a model can read', () => {
  assert.deepEqual(toModelResult({ content: [{ type: 'text', text: 'ignored' }], structuredContent: { degrees: 21 } }, LIMIT), {
    output: { degrees: 21 },
    isError: false,
  });
  assert.deepEqual(toModelResult({ structuredContent: [1, 2] }, LIMIT), { output: [1, 2], isError: false });
  const parts = [
    { type: 'text', text: 'one' },
    { type: 'image', mimeType: 'image/png', data: 'AAAA' },
    { type: 'resource', resource: { uri: 'file:///a.txt', text: 'inside' } },
    { type: 'resource_link', name: 'report', uri: 'https://example.com/r' },
  ];
  assert.equal(toModelResult({ content: parts }, LIMIT).output, 'one\n[image image/png]\ninside\n[link report https://example.com/r]');
  assert.deepEqual(toModelResult({ content: [{ type: 'text', text: 'City not found' }], structuredContent: {}, isError: true }, LIMIT), {
    output: 'City not found',
    isError: true,
  });
  assert.match(toModelResult({ content: [] }, LIMIT).output, /no content/);
  assert.match(toModelResult(undefined, LIMIT).output, /no content/);
});

test('a long result is cut and says so', () => {
  const { output } = toModelResult({ content: [{ type: 'text', text: 'a'.repeat(250) }] }, LIMIT);
  assert.ok(output.startsWith('a'.repeat(LIMIT)));
  assert.match(output, /100 of 250 characters/);
  assert.equal(typeof toModelResult({ structuredContent: { text: 'a'.repeat(250) } }, LIMIT).output, 'string');
});

test('an address that is kept holds no user, password, query value or fragment, and stays the same when read again', () => {
  const kept = safeAddress('https://user:pass@example.com/mcp?api_key=secret-value#top');
  assert.match(kept, /^https:\/\/example\.com\/mcp#q[0-9a-z]+$/);
  assert.equal(safeAddress(kept), kept);
  assert.notEqual(safeAddress('https://example.com/mcp?set=a'), safeAddress('https://example.com/mcp?set=b'));
  assert.equal(safeAddress('http://localhost:3001/mcp'), 'http://localhost:3001/mcp');
  assert.equal(safeAddress('javascript:alert(1)'), '');
  assert.equal(safeAddress(null), '');
});

test('a setup from outside is read again, and what is written reads back the same', () => {
  const setup = writeSetup(
    readSetup({
      servers: [
        { url: 'http://localhost:3001/mcp', alias: 'my tools', approval: 'always', tools: { echo: 'auto', drop: 'sometimes', __proto__: null } },
        { url: 'http://localhost:3001/mcp', alias: 'again' },
        { url: 'http://localhost:3002/mcp', alias: 'my tools', enabled: false, token: 'secret' },
        { url: 'file:///etc/passwd' },
        null,
      ],
      local: { samples: { enabled: false, tools: { roll_dice: 'off' } } },
      callTimeoutMs: 5,
    }),
  );
  assert.deepEqual(setup, {
    servers: [
      { url: 'http://localhost:3001/mcp', alias: 'my_tools', enabled: true, approval: 'hint', tools: { echo: 'auto' } },
      { url: 'http://localhost:3002/mcp', alias: 'my_tools_2', enabled: false, approval: 'hint', tools: {} },
    ],
    local: { samples: { enabled: false, approval: 'auto', tools: { roll_dice: 'off' } } },
    callTimeoutMs: 1000,
  });
  assert.deepEqual(writeSetup(readSetup(setup)), setup);
  assert.deepEqual(writeSetup(readSetup('nothing')), { servers: [], local: {}, callTimeoutMs: null });
});
