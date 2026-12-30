#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { DIST, LOCAL_HOST, createStaticServer } from './static-server.js';

const DEFAULT_PORT = 8788;
const LAST_PORT = 65535;
const USAGE =
  'Usage: nunchi-voice [--port <number>] [--no-open] [--no-demo]\n\nServes Nunchi Voice on http://localhost, to this computer only, and opens it in your browser. --no-demo leaves out the recorded demo.';
const OPENERS = { darwin: ['open'], win32: ['cmd', '/c', 'start', ''] };

function stopWith(message) {
  console.error(message);
  process.exit(1);
}

function readOptions() {
  try {
    return parseArgs({
      options: { port: { type: 'string' }, 'no-open': { type: 'boolean' }, 'no-demo': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
    }).values;
  } catch (error) {
    return stopWith(`${error.message}\n\n${USAGE}`);
  }
}

function readPort(text) {
  if (text === undefined) return DEFAULT_PORT;
  if (!/^\d+$/.test(text) || Number(text) > LAST_PORT) stopWith(`Not a port: ${text} (give 0 to ${LAST_PORT})`);
  return Number(text);
}

function openInBrowser(url) {
  const [command, ...commandArguments] = OPENERS[process.platform] ?? ['xdg-open'];
  spawn(command, [...commandArguments, url], { stdio: 'ignore', detached: true })
    .on('error', () => {})
    .unref();
}

const options = readOptions();
if (options.help) {
  console.log(USAGE);
  process.exit(0);
}
let port = readPort(options.port);
if (!existsSync(DIST)) stopWith('dist/ is missing. Run `npm run build` first.');
const server = createStaticServer();
server.on('error', (error) => {
  if (error.code !== 'EADDRINUSE' || options.port !== undefined) stopWith(error.message);
  port += 1;
  server.listen(port, LOCAL_HOST);
});
server.on('listening', () => {
  const url = `http://localhost:${server.address().port}${options['no-demo'] ? '/?demo=off' : ''}`;
  console.log(`Nunchi Voice: ${url}\nYour key goes from the browser straight to the provider. Ctrl+C to stop.`);
  if (!options['no-open']) openInBrowser(url);
});
server.listen(port, LOCAL_HOST);
