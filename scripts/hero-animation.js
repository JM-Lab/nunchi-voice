import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { openPage, sleep } from './chrome.js';
import { HERO_STAGE, heroStageHtml } from './hero-stage.js';

const SAME_ORIGIN_FILE = 'page.css';
const SHOWN_PRESET = 'default.agent';
const FRAME_MS = 125;
const TAIL_MS = 2500;
const MAX_RECORDING_MS = 40000;
const COLORS_BESIDE_TRANSPARENT = '255';
const PALETTE_SAMPLES = 12;
const ENCODERS = 4;
const runFile = promisify(execFile);

const STAGE_HELPERS = `
  window.screenRoot = (name) => document.querySelector('iframe[name=' + name + ']').contentDocument?.getElementById('nunchi-voice')?.shadowRoot;
  window.inScreen = (name, selector) => screenRoot(name)?.querySelector(selector);
  true`;
const SCREENS_READY =
  "['desktop', 'phone'].every((name) => inScreen(name, '[part=\"session-toggle\"]')?.textContent && getComputedStyle(inScreen(name, '.vap')).display === 'flex')";
const PREPARE_SCREENS = `(() => {
  for (const name of ['desktop', 'phone']) inScreen(name, '[part="connection-switch"]').querySelectorAll('button')[1].click();
  const preset = inScreen('desktop', 'select[id$="-preset"]');
  preset.value = '${SHOWN_PRESET}';
  preset.dispatchEvent(new Event('change'));
  [...inScreen('phone', '[part="voice-mode"]').querySelectorAll('button')].find((button) => button.getAttribute('aria-pressed') === 'false').click();
})()`;
const START_BOTH = "inScreen('desktop', '[part=\"session-toggle\"]').click(); inScreen('phone', '[part=\"voice-open\"]').click()";
const FIRST_WORDS = "Boolean(inScreen('desktop', '.bubble.user'))";
const MOMENT = `({
  interrupted: Boolean(inScreen('desktop', '.tag.warn')),
  bothSpeaking: screenRoot('desktop').querySelectorAll('.bubble').length === 4 && inScreen('phone', '[part="voice-mode"]').dataset.status === 'speaking' && inScreen('phone', '.voice-caption').textContent.length > 30,
})`;

async function openStage(theme, baseUrl) {
  const page = await openPage({ ...HERO_STAGE, colorScheme: theme });
  await page.goto(`${baseUrl}${SAME_ORIGIN_FILE}`, { waitForApp: false });
  await page.evaluate(`document.documentElement.innerHTML = ${JSON.stringify(heroStageHtml({ theme, appUrl: `${baseUrl}?lang=en` }))}; true`);
  await page.evaluate(STAGE_HELPERS);
  await page.waitFor(SCREENS_READY);
  await page.evaluate(PREPARE_SCREENS);
  return page;
}

async function record(page, directory) {
  await page.evaluate(START_BOTH);
  await page.waitFor(FIRST_WORDS);
  const frames = [];
  const startedAt = Date.now();
  let endsAt = MAX_RECORDING_MS;
  for (let shownAt = 0; shownAt < endsAt; shownAt = Date.now() - startedAt) {
    const [{ interrupted, bothSpeaking }, image] = await Promise.all([page.evaluate(MOMENT), page.screenshot()]);
    const file = join(directory, `frame-${frames.length}.png`);
    writeFileSync(file, image);
    frames.push({ file, shownAt, bothSpeaking });
    if (interrupted) endsAt = Math.min(endsAt, shownAt + TAIL_MS);
    await sleep(Math.max(0, startedAt + shownAt + FRAME_MS - Date.now()));
  }
  return frames.map((frame, index) => ({ ...frame, duration: (frames[index + 1]?.shownAt ?? frame.shownAt + FRAME_MS) - frame.shownAt }));
}

function startFromBothSpeaking(frames) {
  const opening = Math.max(
    0,
    frames.findIndex((frame) => frame.bothSpeaking),
  );
  return [...frames.slice(opening), ...frames.slice(0, opening)];
}

async function inTurns(items, work) {
  const queue = items.entries();
  await Promise.all(
    Array.from({ length: ENCODERS }, async () => {
      for (const [index, item] of queue) await work(item, index);
    }),
  );
}

async function encode(frames, directory, output) {
  const palette = join(directory, 'palette.png');
  const whole = (index) => join(directory, `whole-${index}.gif`);
  const changed = (index) => join(directory, `changed-${index}.gif`);
  const sampleStep = Math.ceil(frames.length / PALETTE_SAMPLES);
  const samples = frames.filter((frame, index) => index % sampleStep === 0).map((frame) => frame.file);
  await runFile('magick', [...samples, '-sample', '50%', '-append', '+dither', '-colors', COLORS_BESIDE_TRANSPARENT, '-unique-colors', palette]);
  await inTurns(frames, (frame, index) => runFile('magick', [frame.file, '+dither', '-remap', palette, whole(index)]));
  await inTurns(frames.slice(1), (frame, index) =>
    runFile('magick', [whole(index), whole(index + 1), '-layers', 'OptimizeFrame', '-layers', 'OptimizeTransparency', '-delete', '0', changed(index + 1)]),
  );
  const pieces = frames.flatMap((frame, index) => ['-delay', String(Math.round(frame.duration / 10)), index === 0 ? whole(index) : changed(index)]);
  await runFile('magick', ['-loop', '0', '-dispose', 'none', ...pieces, output]);
}

export async function captureHeroAnimation(theme, baseUrl, output) {
  const directory = mkdtempSync(join(tmpdir(), 'voice-ai-hero-'));
  try {
    const page = await openStage(theme, baseUrl);
    const frames = await record(page, directory).finally(page.close);
    await encode(startFromBothSpeaking(frames), directory, output);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
