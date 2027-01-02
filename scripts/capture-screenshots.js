import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticServer } from '../bin/static-server.js';
import { openPage, sleep } from './chrome.js';
import { FAKE_PROVIDERS_SCRIPT } from './browser-fake-providers.js';
import { captureHeroAnimation } from './hero-animation.js';
import { ORDER_TOOLS, createLocalMcpServer } from './local-mcp-server.js';
import { asCode, count, hasDatabase, stateIs, withTables } from './playground-page.js';
import { sampleUsage, savedSession, writeUsage } from './sample-usage.js';
import { SUB_PATH } from './serve.js';

const IMAGE_DIRECTORY = fileURLToPath(new URL('../docs/images/', import.meta.url));
const THEMES = ['light', 'dark'];
const DESKTOP = { width: 1280, height: 760, scale: 1.5 };
const PHONE = { width: 390, height: 760, mobile: true, scale: 2 };
const HISTORY_CLIP_HEIGHT = 360;
const SETUP_CLIP_HEIGHT = 580;
const INSPECT_CLIP_HEIGHT = 608;
const TOOLS_VIEW = { width: 1280, height: 960, scale: 1.5 };
const COMPARE_VIEW = { width: 1290, height: 860, scale: 1.5 };
const COMPARE_RESULTS_ROOM = 80;
const SHARE_VIEW = { width: 1280, height: 760, scale: 2 };
const SERVERS_VIEW = { width: 1280, height: 900, scale: 1.5 };
const USAGE_VIEW = { width: 1280, height: 1180, scale: 1.5 };
const USAGE_DAYS = 14;
const SAMPLE_REASON = 'HTTP 429: You exceeded your current quota.';
const ASK_MARGIN = 12;
const LOCAL_MCP_PORT = 3001;
const SHARED_MODEL = 'gpt-realtime-2.1';
const SHARED_SERVER = 'https://orders.example.com/mcp';
const CANCEL_TOOL = { ...ORDER_TOOLS[0], name: 'cancel_order', description: 'Cancels an order.', annotations: { readOnlyHint: false } };
const COMPARISON_SCENE = JSON.parse(readFileSync(new URL('comparison-scene.json', import.meta.url), 'utf8'));
const OPEN_COMPARE = 'allInApp(\'[part="screen-switch"] button\')[1].click()';
const ONLY = process.argv.find((argument) => argument.startsWith('--only='))?.slice('--only='.length);
const SHOWN_PRESET = 'default.agent';
const OPENED_EVENT = 'input_audio_transcription.completed';
const VOICE_SPEAKING = "inApp('[part=\"voice-mode\"]').dataset.status === 'speaking' && inApp('.voice-caption').textContent.length > 20";

const DEMO_MODE = "inApp('[part=\"connection-switch\"]').querySelectorAll('button')[1].click()";
const LIVE_MODE = "inApp('[part=\"connection-switch\"]').querySelectorAll('button')[0].click()";
const TOGGLE_SESSION = 'inApp(\'[part="session-toggle"]\').click()';
const OPEN_VOICE_MODE = "inApp('.voice-open').click()";
const TURN_ON_CAPTIONS =
  "[...inApp('[part=\"voice-mode\"]').querySelectorAll('button')].find((button) => button.getAttribute('aria-pressed') === 'false')?.click()";
const OPEN_HISTORY = 'inApp(\'[part="history-toggle"]\').click()';
const COST_SHOWN = "allInApp('.metrics dd.cost-part').length === 2";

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
    await page.waitFor('Boolean(inApp(\'[part="history"] .record\'))');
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

async function captureTools(theme, baseUrl) {
  const page = await openPage({ ...TOOLS_VIEW, colorScheme: theme, fakeMicrophone: true, initScript: FAKE_PROVIDERS_SCRIPT });
  const deliver = (message) => page.evaluate(`fakeProvider.socket().deliver(${JSON.stringify(message)})`);
  const say = async (userText, botText) => {
    await deliver({ serverContent: { inputTranscription: { text: userText } } });
    if (botText) await deliver({ serverContent: { outputTranscription: { text: botText }, turnComplete: true } });
  };
  const callTool = async (id, name, args) => {
    await deliver({ toolCall: { functionCalls: [{ id, name: `localhost_${LOCAL_MCP_PORT}__${name}`, args }] } });
    await page.waitFor("['done', 'asked'].includes(allInApp('.tool-card').at(-1)?.dataset.state)");
  };
  try {
    await page.goto(new URL('../', baseUrl).href, { waitForApp: false });
    await page.evaluate(`(async () => {
      document.body.innerHTML = '<div data-playground-host style="height: 100vh"></div>';
      document.body.style.margin = 0;
      const { mountPlayground } = await import(${JSON.stringify(new URL('nunchi-voice.js', baseUrl).href)});
      mountPlayground(document.querySelector('[data-playground-host]'), {
        language: 'en',
        credentials: { google: async () => ({ token: 'auth_tokens/screenshot' }) },
        mcpServers: [{ url: 'http://localhost:${LOCAL_MCP_PORT}/mcp' }],
      });
    })()`);
    await page.installAppHelpers();
    await page.evaluate(TOGGLE_SESSION);
    await page.waitFor(stateIs('ready'));
    await say('Where is my order 42?');
    await callTool('call_status', 'order_status', { order_id: '42' });
    await say('', 'Order 42 is on its way. It arrives on Friday.');
    await say('Then cancel it, please.');
    await callTool('call_cancel', 'cancel_order', { order_id: '42' });
    await say('', 'Shall I cancel order 42?');
    await page.evaluate("allInApp('.tool-trace')[0].open = true");
    await page.waitFor("allInApp('.tool-trace-body')[0].textContent.includes('tools/call')");
    await page.evaluate("allInApp('.source-name')[0].scrollIntoView({ block: 'center' }); inApp('.bubble.user').scrollIntoView({ block: 'start' })");
    await sleep(300);
    save(`tools-${theme}.png`, await page.screenshot());
    await page.evaluate("allInApp('.tool-trace')[0].open = false; allInApp('.bubble').at(-1).scrollIntoView({ block: 'end' })");
    await sleep(300);
    const earlierHeight = await page.evaluate("allInApp('.bubble.user').at(-1).getBoundingClientRect().top - inApp('.messages').getBoundingClientRect().top");
    save(`ask-${theme}.png`, await page.screenshot('.messages', Infinity, earlierHeight - ASK_MARGIN));
  } finally {
    await page.close();
  }
}

async function captureServers(theme, baseUrl) {
  await withPage(SERVERS_VIEW, theme, baseUrl, async (page) => {
    await page.evaluate('inApp(\'[id$="-mcp-open"]\').click()');
    await page.waitFor("Boolean(inApp('.mcp-screen input[name=url]'))");
    await page.evaluate(
      `(() => { const field = inApp('.mcp-screen input[name=url]'); field.focus(); field.value = 'http://localhost:${LOCAL_MCP_PORT}/mcp'; })()`,
    );
    await page.pressEnter();
    await page.waitFor("inApp('.mcp-offered').textContent.startsWith('3 ')");
    await sleep(500);
    await page.evaluate("inApp('.mcp-body').scrollTop = 0");
    save(`servers-${theme}.png`, await page.screenshot());
  });
}

async function captureCompare(theme, baseUrl) {
  await withPage(COMPARE_VIEW, theme, baseUrl, async (page) => {
    await page.evaluate(OPEN_COMPARE);
    await page.waitFor("Boolean(inApp('.compare-head'))");
    await page.waitFor(hasDatabase('nunchi-voice-comparisons'));
    await page.evaluate(withTables('nunchi-voice-comparisons', `await putRow('comparisons', ${asCode(COMPARISON_SCENE)});`));
    await page.goto(`${baseUrl}?lang=en`);
    await page.evaluate(OPEN_COMPARE);
    await page.waitFor("allInApp('.compare-lane').length === 3");
    await page.evaluate(LIVE_MODE);
    await page.evaluate("inApp('.compare-debug > summary').click()");
    const handle = await page.evaluate(
      "(() => { const box = inApp('.split-handle').getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()",
    );
    await page.dragMouse(handle, handle.y - COMPARE_RESULTS_ROOM);
    await page.evaluate('appRoot().activeElement?.blur()');
    save(`compare-${theme}.png`, await page.screenshot());
  });
}

async function captureShare(theme, baseUrl) {
  await withPage(SHARE_VIEW, theme, baseUrl, async (page) => {
    await page.goto(`${baseUrl}?lang=en&model=${SHARED_MODEL}&u=${encodeURIComponent(SHARED_SERVER)}`);
    await page.waitFor("Boolean(inApp('[part=guide-connect-0]'))");
    save(`link-${theme}.png`, await page.screenshot('[part="setup-guide"]'));
    const toolSetup = JSON.stringify({ servers: [{ url: SHARED_SERVER }] });
    await page.evaluate(`localStorage.setItem('nunchi-voice.saved-tools', ${asCode(toolSetup)})`);
    await page.goto(`${baseUrl}?lang=en&model=${SHARED_MODEL}`);
    await page.evaluate("inApp('[part=share-open]').click()");
    await page.waitFor("inApp('.share-preview img').naturalWidth > 0");
    save(`share-${theme}.png`, await page.screenshot('[part="share-dialog"]'));
  });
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

async function captureUsage(theme, baseUrl) {
  await withPage(USAGE_VIEW, theme, baseUrl, async (page) => {
    const rows = sampleUsage({ now: Date.now(), days: USAGE_DAYS });
    const records = rows
      .filter(({ part }) => part === 'voice')
      .map((row, index) => savedSession(row, { eventCount: Math.round(row.sessionSeconds / 4), notes: index === 1 ? [SAMPLE_REASON] : [] }));
    await page.evaluate(writeUsage(rows));
    await page.evaluate(`localStorage.setItem('nunchi-voice.history', ${asCode(JSON.stringify(records))})`);
    await page.goto(`${baseUrl}?lang=en`);
    await page.evaluate(`inApp('[data-screen="usage"]').click()`);
    await page.waitFor(`${count('.session')} > 0`);
    save(`usage-${theme}.png`, await page.screenshot());
  });
}

mkdirSync(IMAGE_DIRECTORY, { recursive: true });
const server = createStaticServer({ subPath: SUB_PATH });
await new Promise((resolveListening) => server.listen(0, '127.0.0.1', resolveListening));
const localServer = createLocalMcpServer({ tools: [...ORDER_TOOLS, CANCEL_TOOL] }).server;
await new Promise((resolveListening) => localServer.listen(LOCAL_MCP_PORT, 'localhost', resolveListening));
const baseUrl = `http://127.0.0.1:${server.address().port}${SUB_PATH}/`;
try {
  for (const group of [
    { animation: captureHero },
    {
      desktop: captureDesktop,
      phone: capturePhone,
      tools: captureTools,
      servers: captureServers,
      usage: captureUsage,
      compare: captureCompare,
      share: captureShare,
    },
  ]) {
    const captures = Object.entries(group).filter(([name]) => !ONLY || ONLY.split(',').includes(name));
    await Promise.all(captures.flatMap(([, capture]) => THEMES.map((theme) => capture(theme, baseUrl))));
  }
} finally {
  server.close();
  localServer.close();
}
