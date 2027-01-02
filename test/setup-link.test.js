import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSetupLink, isPrivateAddress, readSetupLink, sortForSharing, writeSetupLink } from '../src/lib/setup-link.js';
import { createKeptSetupLink } from '../src/storage/kept-setup-link.js';
import { createValueStore } from '../src/storage/value-store.js';
import { createMemoryStorage } from './helpers/fake-browser.js';

const PAGE = 'https://voice.example.com/nunchi';
const REGISTERED = { registryName: 'io.github.owner/weather' };
const ADDRESSED = { url: 'https://mcp.example.com/mcp' };

test('a link names a model and servers, by registry name or by address, in its own order', () => {
  const link = readSetupLink('?lang=en&u=mcp.example.com/mcp&model=gpt-live-1.2&r=io.github.owner/weather&demo=off');
  assert.deepEqual(link, { model: 'gpt-live-1.2', servers: [ADDRESSED, REGISTERED] });
  assert.equal(readSetupLink('?lang=en&demo=off'), null);
  assert.equal(readSetupLink(''), null);
});

test('what a stranger may have written into a link is dropped unless it is a name or a web address', () => {
  for (const query of [
    'r=no-slash',
    'r=a/b/c',
    'r=<img>/x',
    'u=javascript:alert(1)',
    'u=file:///etc/passwd',
    'u=https://user:secret@mcp.example.com/mcp',
    'u=',
    'model=<script>',
    `model=${'a'.repeat(101)}`,
  ])
    assert.equal(readSetupLink(query), null, query);
  const many = Array.from({ length: 9 }, (unused, index) => `u=server${index}.example.com`).join('&');
  assert.equal(readSetupLink(`${many}&u=server0.example.com`).servers.length, 5);
  assert.equal(cleanSetupLink('model=x'), null);
  assert.deepEqual(cleanSetupLink({ servers: [null, { url: 5 }, ADDRESSED, ADDRESSED] }), { model: null, servers: [ADDRESSED] });
});

test('a written link is short, reads back the same and cannot end a Markdown link early', () => {
  const link = { model: 'gemini-4-live', servers: [REGISTERED, ADDRESSED] };
  const written = writeSetupLink(`${PAGE}?lang=ko#top`, link);
  assert.equal(written, `${PAGE}?model=gemini-4-live&r=io.github.owner/weather&u=mcp.example.com/mcp`);
  assert.deepEqual(readSetupLink(new URL(written).search), link);
  const odd = { model: 'gemini-4-live', servers: [{ url: 'http://mcp.example.com/a(b)&c' }] };
  const oddLink = writeSetupLink(PAGE, odd);
  assert.doesNotMatch(oddLink, /[()]/);
  assert.deepEqual(readSetupLink(new URL(oddLink).search), odd);
});

test('servers nobody else can open, and addresses that may hold a key, stay out of a link', () => {
  for (const url of [
    'http://localhost:3001/mcp',
    'http://127.0.0.1/mcp',
    'http://[::1]/mcp',
    'http://192.168.0.7/mcp',
    'http://nas/mcp',
    'http://shop.local/mcp',
  ])
    assert.equal(isPrivateAddress(url), true, url);
  for (const url of ['https://mcp.example.com/mcp', 'https://8.8.8.8/mcp', 'https://local.example.com/mcp']) assert.equal(isPrivateAddress(url), false, url);
  const server = (url) => ({ url, label: url });
  const open = Array.from({ length: 6 }, (unused, index) => server(`https://server${index}.example.com/mcp`));
  const sorted = sortForSharing([
    server('http://localhost:3001/mcp'),
    server('https://mcp.example.com/mcp#q1abc'),
    server('https://mcp.example.com/mcp?key=1'),
    server('https://server0.example.com/mcp#2'),
    ...open,
  ]);
  assert.deepEqual(sorted.shared, open.slice(0, 5));
  assert.equal(sorted.onlyHere.length, 1);
  assert.equal(sorted.withQuery.length, 2);
  assert.deepEqual(sorted.tooMany, open.slice(5));
});

test('a sign-in that comes back without the link finds it again, and a later visit without one does not', () => {
  const kept = createKeptSetupLink({ values: createValueStore({ storage: createMemoryStorage(), prefix: 'test' }) });
  const link = { model: 'gpt-live-1.2', servers: [REGISTERED] };
  const visit = (given, query) => kept.choose({ given, query: new URLSearchParams(query) });
  assert.deepEqual(visit(link, '?model=gpt-live-1.2'), link);
  assert.deepEqual(visit(null, '?code=a&state=b'), link);
  assert.deepEqual(visit(null, '?error=denied&state=b'), link);
  assert.equal(visit(null, ''), null);
  assert.equal(visit(null, '?code=a&state=b'), null);
  visit(link, '');
  kept.forget();
  assert.equal(visit(null, '?code=a&state=b'), null);
});
