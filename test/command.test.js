import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin', import.meta.url));
const packageRoot = mkdtempSync(join(tmpdir(), 'nunchi-voice-command-'));
const command = join(packageRoot, 'bin', 'nunchi-voice.js');
cpSync(BIN, join(packageRoot, 'bin'), { recursive: true });
mkdirSync(join(packageRoot, 'dist'));
writeFileSync(join(packageRoot, 'package.json'), '{"type":"module"}');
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
