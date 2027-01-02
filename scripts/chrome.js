import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];
const START_TIMEOUT_MS = 60000;
const MAX_RUNNING_CHROMES = 2 * availableParallelism();
const LAST_WORDS_LENGTH = 1500;
const FAKE_MICROPHONE_FLAGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
// GitHub's Ubuntu runners block the user namespaces that Chrome's sandbox needs.
const SANDBOX_FLAGS = process.env.CI && process.platform === 'linux' ? ['--no-sandbox'] : [];
const APP_HELPERS = `
  window.appRoot = () => document.querySelector('[data-playground-host]')?.shadowRoot ?? document.getElementById('nunchi-voice')?.shadowRoot;
  window.inApp = (selector) => appRoot().querySelector(selector);
  window.allInApp = (selector) => [...appRoot().querySelectorAll(selector)];
  true`;
const APP_READY =
  "Boolean(document.getElementById('nunchi-voice')?.shadowRoot?.querySelector('[part=\"session-toggle\"]')?.textContent) && getComputedStyle(document.getElementById('nunchi-voice').shadowRoot.querySelector('.vap')).display === 'flex'";
const POLL_MS = 100;
const runningChromes = new Set();
const waitingToStart = [];
process.on('exit', () => runningChromes.forEach((chrome) => chrome.kill()));

export const sleep = (milliseconds) => new Promise((resolveSleep) => setTimeout(resolveSleep, milliseconds));

export function findChrome() {
  return CHROME_CANDIDATES.find((candidate) => candidate && existsSync(candidate)) ?? null;
}

function debuggerAddress(chrome) {
  return new Promise((resolveAddress, rejectAddress) => {
    let output = '';
    const giveUp = (reason) => rejectAddress(new Error(`Chrome ${reason}. Its last words: ${output.trim().slice(-LAST_WORDS_LENGTH) || 'none'}`));
    const timer = setTimeout(() => giveUp('did not start in time'), START_TIMEOUT_MS);
    chrome.once('exit', (code, signal) => {
      clearTimeout(timer);
      giveUp(`stopped while starting (${signal ?? code})`);
    });
    chrome.stderr.on('data', (chunk) => {
      output += chunk;
      const found = output.match(/DevTools listening on ws:\/\/([^/\s]+)/);
      if (!found) return;
      clearTimeout(timer);
      resolveAddress(found[1]);
    });
  });
}

async function roomForOneMore() {
  while (runningChromes.size >= MAX_RUNNING_CHROMES) await new Promise((resolveRoom) => waitingToStart.push(resolveRoom));
}

function describeConsoleCall(params) {
  return params.args.map((argument) => argument.value ?? argument.description ?? '').join(' ');
}

export async function openPage({ width, height, mobile = false, scale = 1, colorScheme = 'light', fakeMicrophone = false, initScript = null }) {
  const chromePath = findChrome();
  if (!chromePath) throw new Error('Chrome not found. Set CHROME_PATH to a Chrome or Chromium binary.');
  await roomForOneMore();
  const profileDirectory = mkdtempSync(join(tmpdir(), 'voice-ai-chrome-'));
  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDirectory}`,
      '--hide-scrollbars',
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      '--no-first-run',
      ...SANDBOX_FLAGS,
      ...(fakeMicrophone ? FAKE_MICROPHONE_FLAGS : []),
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  runningChromes.add(chrome);
  const address = await debuggerAddress(chrome);
  const targets = await (await fetch(`http://${address}/json`)).json();
  const socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolveOpen) => socket.addEventListener('open', resolveOpen));
  const pending = new Map();
  const problems = [];
  let nextId = 1;

  socket.addEventListener('message', (frame) => {
    const message = JSON.parse(frame.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
    if (message.method === 'Runtime.exceptionThrown')
      problems.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') problems.push(describeConsoleCall(message.params));
  });

  function send(method, params = {}) {
    return new Promise((resolveReply) => {
      const id = nextId;
      nextId += 1;
      pending.set(id, resolveReply);
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression) {
    const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (reply.result.exceptionDetails) throw new Error(reply.result.exceptionDetails.exception?.description ?? reply.result.exceptionDetails.text);
    return reply.result.result.value;
  }

  async function waitFor(expression, { timeoutMs = 30000 } = {}) {
    const deadline = Date.now() + timeoutMs;
    while (!(await evaluate(expression))) {
      if (Date.now() > deadline) throw new Error(`Timed out waiting for: ${expression}`);
      await sleep(POLL_MS);
    }
  }

  async function goto(url, { waitForApp = true } = {}) {
    await send('Page.navigate', { url });
    await waitFor("document.readyState === 'complete'");
    await evaluate(APP_HELPERS);
    if (waitForApp) await waitFor(APP_READY);
  }

  async function screenshot(selector = null, maxHeight = Infinity, skippedHeight = 0) {
    const box = selector
      ? await evaluate(`(() => {
      const box = (window.inApp?.(${JSON.stringify(selector)}) ?? document.querySelector(${JSON.stringify(selector)})).getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    })()`)
      : null;
    const clip = box ? { ...box, y: box.y + skippedHeight, height: Math.min(box.height - skippedHeight, maxHeight), scale: 1 } : undefined;
    const reply = await send('Page.captureScreenshot', { format: 'png', clip });
    return Buffer.from(reply.result.data, 'base64');
  }

  async function pressEnter() {
    const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...enter });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });
  }

  async function moveMouse({ x, y }) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  }

  async function dragMouse(from, toY) {
    const held = { button: 'left', buttons: 1 };
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...from, clickCount: 1, ...held });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...from, y: toY, ...held });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...from, y: toY, clickCount: 1, button: 'left' });
  }

  async function dragMouseAcross(from, to) {
    const held = { button: 'left', buttons: 1 };
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...from, clickCount: 1, ...held });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...to, ...held });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...to, clickCount: 1, button: 'left' });
  }

  async function swipe(from, to) {
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    for (const point of [middle, to]) await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  async function tap({ x, y }) {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  async function resize(viewport) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: viewport.scale ?? 1,
      mobile: viewport.mobile ?? false,
    });
  }

  async function close() {
    socket.close();
    if (chrome.kill()) await once(chrome, 'exit');
    runningChromes.delete(chrome);
    waitingToStart.shift()?.();
    chrome.stderr.destroy();
    await rm(profileDirectory, { recursive: true, force: true, maxRetries: 5 });
  }

  await send('Runtime.enable');
  await send('Page.enable');
  if (initScript) await send('Page.addScriptToEvaluateOnNewDocument', { source: initScript });
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: colorScheme }] });
  return {
    evaluate,
    waitFor,
    goto,
    screenshot,
    pressEnter,
    moveMouse,
    dragMouse,
    dragMouseAcross,
    swipe,
    tap,
    resize,
    problems,
    close,
    installAppHelpers: () => evaluate(APP_HELPERS),
  };
}
