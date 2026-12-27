import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticServer } from '../bin/static-server.js';
import { openPage, sleep } from './chrome.js';
import { captureHeroAnimation } from './hero-animation.js';
import { SUB_PATH } from './serve.js';

const IMAGE_DIRECTORY = fileURLToPath(new URL('../docs/images/', import.meta.url));
const THEMES = ['light', 'dark'];
const DESKTOP = { width: 1280, height: 760, scale: 1.5 };
const PHONE = { width: 390, height: 760, mobile: true, scale: 2 };
const HISTORY_CLIP_HEIGHT = 360;
const SETUP_CLIP_HEIGHT = 580;
const INSPECT_CLIP_HEIGHT = 608;
const SHOWN_PRESET = 'default.agent';
const OPENED_EVENT = 'input_audio_transcription.completed';
const VOICE_SPEAKING = "inApp('[part=\"voice-mode\"]').dataset.status === 'speaking' && inApp('.voice-caption').textContent.length > 20";

const DEMO_MODE = "inApp('[part=\"connection-switch\"]').querySelectorAll('button')[1].click()";
const TOGGLE_SESSION = 'inApp(\'[part="session-toggle"]\').click()';
const OPEN_VOICE_MODE = "inApp('.voice-open').click()";
const TURN_ON_CAPTIONS =
  "[...inApp('[part=\"voice-mode\"]').querySelectorAll('button')].find((button) => button.getAttribute('aria-pressed') === 'false')?.click()";
const OPEN_HISTORY = 'inApp(\'[part="history-toggle"]\').click()';
const COST_SHOWN = "allInApp('.metrics dd').at(-1).textContent.startsWith('$')";

const bubbles = (selector, minimum) => `allInApp(${JSON.stringify(selector)}).length >= ${minimum}`;
const openTab = (tab) => `inApp('[part="tabs"] [data-tab="${tab}"]').click()`;

function chooseOption(fieldName, value) {
  return `(() => {
    const field = inApp('select[id$="-${fieldName}"]');
    field.value = ${JSON.stringify(value)};
    field.dispatchEvent(new Event('change'));
  })()`;
}

function openEvent(typePart) {
  return `(() => {
    const row = allInApp('.log-row').find((candidate) => candidate.querySelector('.log-type').textContent.includes(${JSON.stringify(typePart)}));
    const list = inApp('.log-rows');
    row.querySelector('.log-line').click();
    list.scrollTop = row.offsetTop - list.offsetTop;
  })()`;
}

function hasImageMagick() {
  try {
    execFileSync('magick', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function save(name, image) {
  writeFileSync(join(IMAGE_DIRECTORY, name), image);
  console.log(`wrote docs/images/${name}`);
}

async function withPage(viewport, theme, baseUrl, work) {
  const page = await openPage({ ...viewport, colorScheme: theme });
  try {
    await page.goto(`${baseUrl}?lang=en`);
    await page.evaluate(DEMO_MODE);
    await work(page);
  } finally {
    await page.close();
  }
}

async function captureHero(theme, baseUrl) {
  if (!hasImageMagick()) {
    console.log('skipped the animation: ImageMagick (magick) is not installed');
    return;
  }
  await captureHeroAnimation(theme, baseUrl, join(IMAGE_DIRECTORY, `hero-${theme}.gif`));
  console.log(`wrote docs/images/hero-${theme}.gif`);
}

async function captureDesktop(theme, baseUrl) {
  await withPage(DESKTOP, theme, baseUrl, async (page) => {
    await page.evaluate(chooseOption('preset', SHOWN_PRESET));
    save(`setup-gemini-${theme}.png`, await page.screenshot('[part="settings"]', SETUP_CLIP_HEIGHT));
    await page.evaluate(TOGGLE_SESSION);
    await page.waitFor(bubbles('.bubble.bot:not(.partial)', 2));
    await page.evaluate(TOGGLE_SESSION);
    await page.evaluate(chooseOption('platform', 'openai'));
    save(`setup-openai-${theme}.png`, await page.screenshot('[part="settings"]', SETUP_CLIP_HEIGHT));
    await page.evaluate(TOGGLE_SESSION);
    await page.waitFor(bubbles('.bubble.bot:not(.partial)', 1));
    await page.waitFor(COST_SHOWN);
    await page.evaluate(TOGGLE_SESSION);
    await page.evaluate(openEvent(OPENED_EVENT));
    save(`inspect-${theme}.png`, await page.screenshot('.panel.debug', INSPECT_CLIP_HEIGHT));
    await page.evaluate(OPEN_HISTORY);
    save(`history-${theme}.png`, await page.screenshot('[part="history"]', HISTORY_CLIP_HEIGHT));
    await page.evaluate(OPEN_HISTORY);
    save(`voice-${theme}.png`, await captureVoiceMode(page));
  });
}

async function captureVoiceMode(page) {
  await page.evaluate(OPEN_VOICE_MODE);
  await page.evaluate(TURN_ON_CAPTIONS);
  await page.waitFor(VOICE_SPEAKING, { timeoutMs: 30000 });
  await sleep(600);
  return page.screenshot();
}

async function capturePhone(theme, baseUrl) {
  await withPage(PHONE, theme, baseUrl, async (page) => {
    await page.evaluate(openTab('settings'));
    save(`phone-settings-${theme}.png`, await page.screenshot());
    await page.evaluate(openTab('conversation'));
    await page.evaluate(TOGGLE_SESSION);
    await page.waitFor(bubbles('.bubble.user', 2));
    save(`phone-conversation-${theme}.png`, await page.screenshot());
    await page.evaluate(openTab('debug'));
    await sleep(500);
    save(`phone-debug-${theme}.png`, await page.screenshot());
  });
}

mkdirSync(IMAGE_DIRECTORY, { recursive: true });
const server = createStaticServer({ subPath: SUB_PATH });
await new Promise((resolveListening) => server.listen(0, '127.0.0.1', resolveListening));
const baseUrl = `http://127.0.0.1:${server.address().port}${SUB_PATH}/`;
try {
  await Promise.all(THEMES.map((theme) => captureHero(theme, baseUrl)));
  await Promise.all(THEMES.flatMap((theme) => [captureDesktop(theme, baseUrl), capturePhone(theme, baseUrl)]));
} finally {
  server.close();
}
