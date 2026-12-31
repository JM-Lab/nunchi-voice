import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticServer, resolveFile } from '../bin/static-server.js';
import { SUB_PATH } from '../scripts/serve.js';
import { MODEL_PRICES, PRICE_TABLE_DATE } from '../src/data/engines.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ENTRY_NAMES = ['nunchi-voice', 'engine', 'audio', 'components'];
const BUILT_FILES = [
  'index.html',
  'auto.js',
  'auto.d.ts',
  'page-storage.js',
  'page.css',
  'prices.json',
  'nunchi-voice.js.map',
  'style.css',
  'mcp-inspector.css',
  'THIRD-PARTY-LICENSES.txt',
  'favicon.svg',
  'pcm-capture-worklet.js',
  'mock-voice/en/bot-0.m4a',
  'mock-voice/ko/typed.m4a',
  ...ENTRY_NAMES.flatMap((name) => [`${name}.js`, `${name}.d.ts`]),
];

test('the build writes one folder with every file the page needs and only relative paths', () => {
  const outdir = mkdtempSync(join(tmpdir(), 'voice-ai-build-'));
  try {
    execFileSync(process.execPath, ['scripts/build.js', '--outdir', outdir], { cwd: ROOT, stdio: 'pipe' });
    for (const file of BUILT_FILES) assert.ok(existsSync(join(outdir, file)), file);
    const chunkFiles = readdirSync(join(outdir, 'chunks'))
      .filter((name) => name.endsWith('.js'))
      .map((name) => join('chunks', name));
    const scripts = [...ENTRY_NAMES.map((name) => `${name}.js`), ...chunkFiles].map((file) => readFileSync(join(outdir, file), 'utf8'));
    const everything = scripts.join('\n');
    assert.doesNotMatch(everything, /from"node:|\brequire\(["'`]/, 'the bundle is browser only');
    assert.ok(everything.includes('pcm-capture-worklet.js') && everything.includes('mock-voice') && everything.includes('style.css'));
    assert.doesNotMatch(everything, /["'`]\/(?:app\.js|style\.css|mock-voice|pcm-capture-worklet\.js)/, 'no absolute asset paths');
    for (const chunk of chunkFiles)
      assert.doesNotMatch(readFileSync(join(outdir, chunk), 'utf8'), /import\.meta\.url/, `${chunk} would look for assets in the chunks folder`);
    const entry = (name) => readFileSync(join(outdir, `${name}.js`), 'utf8');
    assert.ok(entry('nunchi-voice').includes('import.meta.url'), 'assets are found next to the bundle, wherever the host page lives');
    assert.match(entry('nunchi-voice'), /export\s*\{[^}]*mountPlayground/);
    assert.match(entry('engine'), /createSession/);
    assert.deepEqual(JSON.parse(readFileSync(join(outdir, 'prices.json'), 'utf8')), { pricesDate: PRICE_TABLE_DATE, prices: MODEL_PRICES });
    const licenses = readFileSync(join(outdir, 'THIRD-PARTY-LICENSES.txt'), 'utf8');
    for (const bundled of ['mcp-inspector-web', '@modelcontextprotocol/client', 'zod']) assert.match(licenses, new RegExp(`^${bundled} \\d`, 'm'), bundled);
    for (const chunk of chunkFiles) {
      const bundlesPackage = /^chunks\/(?:inspector|webapi)-/.test(chunk);
      assert.equal(existsSync(join(outdir, `${chunk}.map`)), !bundlesPackage, `${chunk}: a source map for our own code only`);
      assert.equal(readFileSync(join(outdir, chunk), 'utf8').includes('sourceMappingURL='), !bundlesPackage, chunk);
    }
    assert.match(entry('components'), /mountConversation/);
    assert.match(entry('audio'), /createSessionAudio/);
    const loadedBy = (file, seen = new Set()) => {
      if (seen.has(file)) return seen;
      seen.add(file);
      for (const [chunkName] of readFileSync(join(outdir, file), 'utf8').matchAll(/chunk-[A-Z0-9]+\.js/g)) loadedBy(join('chunks', chunkName), seen);
      return seen;
    };
    assert.match(everything, /import\("[^"]*inspector-/);
    assert.doesNotMatch(everything, /from"[^"]*inspector-/, 'the MCP screen comes only when somebody opens it');
    const screenText = /conversation\.tryDemo|session-toggle/;
    for (const headless of ['engine', 'audio']) {
      const loaded = [...loadedBy(`${headless}.js`)].map((file) => readFileSync(join(outdir, file), 'utf8')).join('\n');
      assert.doesNotMatch(loaded, screenText, `${headless} loads no screen code or screen text`);
    }
    assert.match([...loadedBy('nunchi-voice.js')].map((file) => readFileSync(join(outdir, file), 'utf8')).join('\n'), screenText);
  } finally {
    rmSync(outdir, { recursive: true, force: true });
  }
});

test('the dev server resolves paths under its sub-path and never outside the served folder', () => {
  const root = resolve('/srv/dist');
  assert.equal(SUB_PATH, '/tools/nunchi-voice');
  assert.equal(resolveFile(root, '/tools/app', '/tools/app/'), join(root, 'index.html'));
  assert.equal(resolveFile(root, '/tools/app', '/tools/app/mock-voice/en/bot-0.m4a?lang=ko'), join(root, 'mock-voice', 'en', 'bot-0.m4a'));
  assert.equal(resolveFile(root, '/tools/app', '/tools/app/../../etc/passwd'), null);
  assert.equal(resolveFile(root, '/tools/app', '/tools/app/%2e%2e/%2e%2e/etc/passwd'), null);
  assert.equal(resolveFile(root, '/tools/app', '/other/index.html'), null);
  assert.equal(resolveFile(root, '/tools/app', '/tools/application/index.html'), null);
});

test('the dev server serves files with their types, redirects the bare sub-path and answers 404 for the rest', async () => {
  const root = mkdtempSync(join(tmpdir(), 'voice-ai-serve-'));
  mkdirSync(join(root, 'mock-voice'));
  writeFileSync(join(root, 'index.html'), '<!doctype html>');
  writeFileSync(join(root, 'app.js'), 'export {};');
  writeFileSync(join(root, 'mock-voice', 'clip.m4a'), 'audio');
  writeFileSync(join(root, 'data.bin'), 'bytes');
  writeFileSync(join(root, 'mine.txt'), 'first');
  const server = createStaticServer({ root, subPath: '/tools/app', pricesFile: join(root, 'mine.txt') });
  await new Promise((resolveListening) => server.listen(0, '127.0.0.1', resolveListening));
  const base = `http://127.0.0.1:${server.address().port}`;
  const typeOf = async (path) => {
    const response = await fetch(`${base}${path}`, { redirect: 'manual' });
    return [response.status, response.headers.get('content-type')];
  };
  try {
    assert.deepEqual(await typeOf('/tools/app/'), [200, 'text/html; charset=utf-8']);
    assert.deepEqual(await typeOf('/tools/app/app.js'), [200, 'text/javascript']);
    assert.deepEqual(await typeOf('/tools/app/mock-voice/clip.m4a'), [200, 'audio/mp4']);
    assert.deepEqual(await typeOf('/tools/app/data.bin'), [200, 'application/octet-stream']);
    assert.equal((await typeOf('/tools/app/missing.js'))[0], 404);
    assert.deepEqual(await typeOf('/tools/app/prices.json'), [200, 'application/json']);
    writeFileSync(join(root, 'mine.txt'), 'second');
    assert.equal(await (await fetch(`${base}/tools/app/prices.json`)).text(), 'second', 'the price file is read anew each time');
    assert.equal((await typeOf('/'))[0], 404);
    for (const path of ['//', '//[']) assert.equal((await typeOf(path))[0], 404, 'an address that is none does not stop the server');
    const redirect = await fetch(`${base}/tools/app`, { redirect: 'manual' });
    assert.equal(redirect.status, 301);
    assert.equal(redirect.headers.get('location'), '/tools/app/');
  } finally {
    server.close();
    rmSync(root, { recursive: true, force: true });
  }
});
