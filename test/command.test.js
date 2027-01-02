import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPriceBook } from '../src/engine.js';

const BIN = fileURLToPath(new URL('../bin', import.meta.url));
const packageRoot = mkdtempSync(join(tmpdir(), 'nunchi-voice-command-'));
const command = join(packageRoot, 'bin', 'nunchi-voice.js');
cpSync(BIN, join(packageRoot, 'bin'), { recursive: true });
mkdirSync(join(packageRoot, 'dist'));
writeFileSync(join(packageRoot, 'package.json'), '{"type":"module"}');
writeFileSync(join(packageRoot, 'dist', 'engine.js'), `export * from ${JSON.stringify(new URL('../src/engine.js', import.meta.url).href)};`);
writeFileSync(join(packageRoot, 'dist', 'index.html'), '<!doctype html><title>built page</title>');
test.after(() => rmSync(packageRoot, { recursive: true, force: true }));

const runToEnd = (...commandArguments) => spawnSync(process.execPath, [command, ...commandArguments], { encoding: 'utf8' });

test('the command serves the built page on this computer and says where', async () => {
  const running = spawn(process.execPath, [command, '--port', '0', '--no-open'], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const [greeting] = await running.stdout.setEncoding('utf8').take(1).toArray();
    const url = greeting.match(/http:\/\/localhost:\d+/)[0];
    const page = await fetch(url.replace('localhost', '127.0.0.1'));
    assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.match(await page.text(), /built page/);
  } finally {
    running.kill();
  }
});

test('without the demo, the command says the address that leaves it out', async () => {
  const running = spawn(process.execPath, [command, '--port', '0', '--no-open', '--no-demo'], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const [greeting] = await running.stdout.setEncoding('utf8').take(1).toArray();
    assert.match(greeting, /http:\/\/localhost:\d+\/\?demo=off\n/);
  } finally {
    running.kill();
  }
});

test('prices of your own are named when the command starts, and the page gets the file', async () => {
  const given = { pricesDate: '2027-01-15', prices: { 'gpt-live-1.2': { activePerMinute: 0.04 } } };
  const file = join(packageRoot, 'my-prices.json');
  writeFileSync(file, JSON.stringify(given));
  const running = spawn(process.execPath, [command, '--port', '0', '--no-open', '--prices', file], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const [greeting] = await running.stdout.setEncoding('utf8').take(1).toArray();
    assert.ok(greeting.includes(`\nPrices: 2027-01-15 (${createPriceBook(given).current().pricesId})\n`));
    const served = await fetch(`${greeting.match(/http:\/\/localhost:\d+/)[0].replace('localhost', '127.0.0.1')}/prices.json`);
    assert.deepEqual(await served.json(), given);
  } finally {
    running.kill();
  }
});

test('prices that cannot be used stop the command, which says where they are wrong', () => {
  const file = join(packageRoot, 'wrong-prices.json');
  const startedWith = (text) => {
    writeFileSync(file, text);
    const { status, stderr } = runToEnd('--no-open', '--prices', file);
    assert.equal(status, 1);
    return stderr;
  };
  assert.match(startedWith('{ "prices": { "mine": { "perMinute": 1 } } }'), /\n- mine: there is no rate called perMinute\n/);
  assert.match(startedWith('{ nothing'), /^Cannot read the prices in .+: .*JSON/);
  assert.match(runToEnd('--no-open', '--prices', join(packageRoot, 'not-there.json')).stderr, /^Cannot read the prices in .+ENOENT/);
});

test('a port that was asked for and is taken stops the command instead of moving on', async () => {
  const blocker = createServer();
  await new Promise((resolveListening) => blocker.listen(0, '127.0.0.1', resolveListening));
  try {
    const running = spawn(process.execPath, [command, '--port', String(blocker.address().port), '--no-open'], { stdio: 'ignore' });
    const exitCode = await new Promise((resolveExit) => running.on('exit', resolveExit));
    assert.equal(exitCode, 1);
  } finally {
    blocker.close();
  }
});

test('help is printed, and a wrong port or option is explained', () => {
  assert.match(runToEnd('--help').stdout, /^Usage: nunchi-voice/);
  assert.match(runToEnd('--port', '70000').stderr, /^Not a port: 70000/);
  const unknownOption = runToEnd('--tunnel');
  assert.equal(unknownOption.status, 1);
  assert.match(unknownOption.stderr, /--tunnel[\s\S]+Usage: nunchi-voice/);
});
