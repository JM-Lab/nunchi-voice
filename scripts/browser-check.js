import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStaticServer } from '../bin/static-server.js';
import { createTranslator } from '../src/i18n/index.js';
import { mockContentFor } from '../src/i18n/mock-content.js';
import { ACCEPTED_KEY, FAKE_PROVIDERS_SCRIPT } from './browser-fake-providers.js';
import { COMPARISON_SCENARIO_COUNT, runComparisonScenarios } from './browser-comparison-check.js';
import { LIVE_SCENARIO_COUNT, runLiveScenarios } from './browser-live-check.js';
import { USAGE_SCENARIO_COUNT, runUsageScenarios } from './browser-usage-check.js';
import { openPage, sleep } from './chrome.js';
import { runLiveCheck } from './live-check.js';
import { ORDER_TOOLS, createLocalMcpServer } from './local-mcp-server.js';
import { asCode, savedRecordsOf, startWithKey, stateIs } from './playground-page.js';
import { SUB_PATH } from './serve.js';

const DESKTOP = { width: 1440, height: 900 };
const LAPTOP = { width: 1024, height: 768 };
const PHONE = { width: 390, height: 800, mobile: true, scale: 2 };
const SMALL_PHONE = { width: 360, height: 740, mobile: true, scale: 2 };
const SCENARIOS = [
  { name: 'desktop, english, gemini live', language: 'en', platformId: 'google', modelId: 'gemini-3.8-live', viewport: DESKTOP },
  { name: 'laptop, english, gpt-live', language: 'en', platformId: 'openai', modelId: 'gpt-live-1.2', viewport: LAPTOP },
  { name: 'phone, korean, realtime', language: 'ko', platformId: 'openai', modelId: 'gpt-realtime-2.1', viewport: PHONE },
  { name: 'small phone, english, gemini live', language: 'en', platformId: 'google', modelId: 'gemini-3.8-live', viewport: SMALL_PHONE },
];
const TOOL_SCENARIOS = [
  { name: 'tools with gemini on a desktop', viewport: DESKTOP, language: 'en', platformId: 'google', modelId: 'gemini-3.8-live' },
  { name: 'tools with realtime on a phone', viewport: PHONE, language: 'ko', platformId: 'openai', modelId: 'gpt-realtime-2.1' },
  { name: 'tools with gpt-live on a small phone', viewport: SMALL_PHONE, language: 'en', platformId: 'openai', modelId: 'gpt-live-1.2' },
];
const SAMPLE_TOOLS_SWITCH = 'inApp(\'input[id$="-tools-sample"]\')';
const PHONE_SIDEWAYS = { width: 874, height: 300, mobile: true, scale: 2 };
const PRESS_WAIT_MS = 600;
const LINK_WAIT_MS = 1500;
const TABS = ['settings', 'conversation', 'debug'];
const RESIZE_SETTLE_MS = 400;
const READABLE_CONVERSATION_PX = 90;
const METER_SAMPLES = 20;
const METER_SAMPLE_MS = 150;
const INTERRUPTIONS_ROW = 5;
const EMBED_BOX = { width: 700, height: 560 };
const HOST_ACCENT = 'rgb(225, 29, 72)';
const HOST_BUTTON_FONT = '31px';
const PUBLISHED_FILES = 'https://cdn.jsdelivr.net/npm/nunchi-voice@0.1/dist/';

const FITS_WIDTH = 'document.documentElement.scrollWidth <= window.innerWidth';
const PANELS_FIT = "allInApp('.panel, .audio-strip, .conversation-body').every((box) => box.offsetParent === null || box.scrollWidth <= box.clientWidth + 1)";
const CONVERSATION_HEIGHT = 'inApp(\'[part="conversation"]\').getBoundingClientRect().height';
const COMPOSER_ON_SCREEN = "inApp('.composer-area').getBoundingClientRect().bottom <= window.innerHeight + 1";
const TITLE_FITS = '(() => { const title = inApp(\'[part="title"]\'); return title.scrollWidth <= title.clientWidth; })()';
const UNNAMED_BUTTONS = `allInApp('button')
  .filter((button) => button.offsetParent !== null && !button.textContent.trim() && !button.title && !button.getAttribute('aria-label'))
  .map((button) => button.getAttribute('part') || button.className)`;
const KEY_SETTLE_MS = 300;
const STYLE_SETTLE_MS = 5000;
const KEY_DIALOG_FITS = `(() => {
  const box = inApp('[part="key-dialog"]').getBoundingClientRect();
  return box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
})()`;
const SESSION_ENDED = "inApp('[part=\"session-state\"]').dataset.state === 'closed'";
const METER_LEVEL = "Number(inApp('[part=\"model-wave\"] .level-meter').getAttribute('aria-valuenow'))";

const AWAY_FROM_ICONS = { x: 1, y: 1 };
const OPEN_HELP = "inApp('.info-bubble:popover-open')";
const OPEN_HELP_FITS = `(() => {
  const box = ${OPEN_HELP}?.getBoundingClientRect();
  return Boolean(box) && box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
})()`;

const LOWEST_CONTRAST = 4.5;
const contrastOf = (selector) => `(() => {
  const brightness = (color) => color.match(/[\\d.]+/g).slice(0, 3)
    .map((channel) => channel / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const style = getComputedStyle(inApp(${JSON.stringify(selector)}));
  const [darker, lighter] = [brightness(style.color), brightness(style.backgroundColor)].sort((first, second) => first - second);
  return (lighter + 0.05) / (darker + 0.05);
})()`;

const helpTarget = (helpIndex) => `(async () => {
  const button = allInApp('.info-button')[${helpIndex}];
  button.scrollIntoView({ block: 'nearest' });
  await new Promise((scrolled) => requestAnimationFrame(() => requestAnimationFrame(scrolled)));
  const box = button.getBoundingClientRect();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, bubbleId: button.popoverTargetElement.id };
})()`;
const click = (part) => `inApp('[part="${part}"]').click()`;
const count = (selector) => `allInApp(${JSON.stringify(selector)}).length`;
const textOf = (selector) => `inApp(${JSON.stringify(selector)})?.textContent ?? null`;
const displayOf = (selector) => `getComputedStyle(inApp(${JSON.stringify(selector)})).display`;

function listenOnAnyPort(httpServer) {
  return new Promise((resolvePort) => httpServer.listen(0, '127.0.0.1', () => resolvePort(httpServer.address().port)));
}

function chooseEngine(platformId, modelId) {
  return `(() => {
    inApp('[part="connection-switch"]').querySelectorAll('button')[1].click();
    const platform = inApp('select[id$="-platform"]');
    platform.value = ${JSON.stringify(platformId)};
    platform.dispatchEvent(new Event('change'));
    const model = inApp('select[id$="-model"]');
    model.value = ${JSON.stringify(modelId)};
    model.dispatchEvent(new Event('change'));
  })()`;
}

async function loudestMeterLevel(page) {
  let loudest = -Infinity;
  for (let i = 0; i < METER_SAMPLES; i++) {
    loudest = Math.max(loudest, await page.evaluate(METER_LEVEL));
    await sleep(METER_SAMPLE_MS);
  }
  return loudest;
}

async function checkLayout(page, expect, where) {
  expect(await page.evaluate(FITS_WIDTH), `${where}: the page is wider than the screen`);
  expect(await page.evaluate(PANELS_FIT), `${where}: a panel scrolls sideways`);
  expect(await page.evaluate(TITLE_FITS), `${where}: the title is cut off`);
  const unnamed = await page.evaluate(UNNAMED_BUTTONS);
  expect(unnamed.length === 0, `${where}: buttons without a name: ${unnamed.join(', ')}`);
}

async function checkTabs(page, expect) {
  for (const tab of TABS) {
    await page.evaluate(`inApp('[part="tabs"] [data-tab="${tab}"]').click()`);
    const shown = await page.evaluate(
      "allInApp('[part=\"panels\"] > [data-tab]').filter((panel) => getComputedStyle(panel).display !== 'none').map((panel) => panel.dataset.tab)",
    );
    expect(shown.length === 1 && shown[0] === tab, `the ${tab} tab shows ${shown.join(', ')}`);
    await checkLayout(page, expect, `${tab} tab`);
  }
  await page.evaluate('inApp(\'[part="tabs"] [data-tab="conversation"]\').click()');
}

async function checkHelp(page, expect, { mobile = false }) {
  const pointAt = mobile ? page.tap : page.moveMouse;
  await page.evaluate('inApp(\'[part="tabs"] [data-tab="settings"]\').click()');
  await page.evaluate("allInApp('details.group').forEach((group) => { group.open = true; })");
  const helpCount = await page.evaluate(count('.info-button'));
  expect(helpCount > 8, `only ${helpCount} settings explain themselves`);
  for (let i = 0; i < helpCount; i++) {
    await page.moveMouse(AWAY_FROM_ICONS);
    const target = await page.evaluate(helpTarget(i));
    await pointAt(target);
    await page
      .waitFor(`${OPEN_HELP}?.id === ${JSON.stringify(target.bubbleId)}`, { timeoutMs: 3000 })
      .catch(() => expect(false, `${target.bubbleId} did not open`));
    expect(await page.evaluate(OPEN_HELP_FITS), `${target.bubbleId} is cut off by the window`);
  }
  await page.evaluate('inApp(\'[part="settings"]\').scrollTop = 0');
  await page.waitFor(`${OPEN_HELP} === null`, { timeoutMs: 3000 }).catch(() => expect(false, 'scrolling left an explanation open'));
}

async function checkKeyDialog(page, expect) {
  await page.evaluate(click('session-toggle'));
  expect(await page.evaluate('inApp(\'[part="key-dialog"]\').open'), 'the start button without a key did not open the key dialog');
  expect(await page.evaluate(KEY_DIALOG_FITS), 'the key dialog does not fit the screen');
  expect(await page.evaluate("appRoot().activeElement?.id.endsWith('-key-input') ?? false"), 'the key field did not get focus');
  await checkLayout(page, expect, 'key dialog');
  await page.evaluate("inApp('.key-actions').querySelectorAll('button')[1].click()");
  expect(!(await page.evaluate('inApp(\'[part="key-dialog"]\').open')), 'cancel left the key dialog open');
  expect(await page.evaluate('appRoot().activeElement === inApp(\'[part="session-toggle"]\')'), 'focus did not return to the start button');
  await page.evaluate('inApp(\'[id$="-key-button"]\').click()');
  await page.evaluate("inApp('input[id$=\"-key-input\"]').value = 'AIzaFakeKeyForBrowserCheck1234'");
  await page.pressEnter();
  await sleep(KEY_SETTLE_MS);
  expect(!(await page.evaluate('inApp(\'[part="key-dialog"]\').open')), 'pressing enter to save left the key dialog open, or the same enter opened it again');
  expect(/1234/.test(await page.evaluate(textOf('[id$="-key-button"]'))), 'pressing enter did not save the key');
  expect((await page.evaluate('inApp(\'[part="session-toggle"]\').dataset.active')) === 'false', 'saving a key from the key button started a session');
}

async function checkSession(page, expect, content) {
  const [firstTurn] = content.dialogue;
  await page.evaluate(click('session-toggle'));
  await page.waitFor(`${count('.bubble.bot')} >= 1`);
  expect((await loudestMeterLevel(page)) > -60, 'the level meter never moved while the model spoke');
  await page.waitFor(`${count('.bubble.bot:not(.partial)')} >= 1`);
  expect((await page.evaluate(textOf('.bubble.user .text'))) === firstTurn.user, 'the first user bubble does not match the script');
  expect((await page.evaluate(textOf('.bubble.bot .text'))) === firstTurn.bot, 'the first answer does not match the script');
  expect(/\d/.test(await page.evaluate(textOf('[part="model-wave"] .waveform-status'))), 'the waveform status shows no received audio');
  await page.waitFor(`${count('.tag.warn')} >= 1`);
  expect((await page.evaluate(`allInApp('[part="metrics"] dd')[${INTERRUPTIONS_ROW}].textContent`)) === '1', 'the interruption was not counted');
  expect((await page.evaluate(count('[part="event-log"] .log-row'))) > 10, 'the event log is nearly empty');
  await page.evaluate(click('session-toggle'));
  await page.waitFor(SESSION_ENDED).catch(() => expect(false, 'the session did not end'));
  expect((await page.evaluate('inApp(\'[part="session-toggle"]\').dataset.active')) === 'false', 'the stop button stayed after the session ended');
}

async function checkHistory(page, expect, prefix) {
  const records = await page.evaluate(savedRecordsOf(prefix));
  expect(records.length === 1, `expected one saved session, found ${records.length}`);
  await page.evaluate(click('history-toggle'));
  await page.waitFor(`${count('[part="history"] .record')} >= 1`);
  expect((await page.evaluate(count('[part="history"] .record'))) === 1, 'the history drawer does not list the session');
  await checkLayout(page, expect, 'history drawer');
  await page.evaluate('inApp(\'[part="history"] .record-open\').click()');
  await page.waitFor('inApp(\'[part="history"]\').hidden').catch(() => expect(false, 'opening a record did not close the drawer'));
  expect((await page.evaluate(count('.bubble'))) === records[0]?.turns.length, 'the reopened record shows a different number of turns');
  expect((await page.evaluate(count('.system-note.neutral'))) === 1, 'the reopened record has no heading');
}

async function checkVoiceMode(page, expect, prefix) {
  await page.evaluate("inApp('.voice-open').click()");
  expect(await page.evaluate('inApp(\'[part="voice-mode"]\').open'), 'voice mode did not open');
  expect((await page.evaluate(displayOf('[part="voice-mode"]'))) === 'grid', 'voice mode is not laid out');
  await page.waitFor("inApp('[part=\"voice-mode\"]').dataset.status === 'speaking'", { timeoutMs: 20000 });
  const painted = await page.evaluate(`(() => {
    const canvas = inApp('.voice-canvas');
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let opaque = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) opaque += 1;
    return opaque;
  })()`);
  expect(painted > 1000, `the sound rings were not drawn (${painted} pixels)`);
  await checkLayout(page, expect, 'voice mode');
  await page.evaluate("[...inApp('[part=\"voice-mode\"]').querySelectorAll('button')].find((button) => button.classList.contains('voice-end')).click()");
  expect(!(await page.evaluate('inApp(\'[part="voice-mode"]\').open')), 'ending voice mode left it open');
  await page.waitFor(SESSION_ENDED).catch(() => expect(false, 'the voice session did not end'));
  expect((await page.evaluate(savedRecordsOf(prefix))).length === 2, 'the voice session was not saved as its own record');
}

async function runScenario(scenario, baseUrl) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`${scenario.name}: ${message}`);
  };
  const page = await openPage(scenario.viewport);
  try {
    await page.goto(`${baseUrl}?lang=${scenario.language}`);
    await checkKeyDialog(page, expect);
    await page.evaluate(chooseEngine(scenario.platformId, scenario.modelId));
    await checkLayout(page, expect, 'first screen');
    await checkHelp(page, expect, scenario.viewport);
    if (scenario.viewport.mobile) await checkTabs(page, expect);
    await checkSession(page, expect, mockContentFor(scenario.language));
    await checkHistory(page, expect, 'nunchi-voice');
    await checkVoiceMode(page, expect, 'nunchi-voice');
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`${scenario.name}: ${error.message}`);
  } finally {
    await page.close();
  }
  return failures;
}

async function runToolScenario(scenario, baseUrl) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`${scenario.name}: ${message}`);
  };
  const { toolScene } = mockContentFor(scenario.language);
  const page = await openPage(scenario.viewport);
  try {
    await page.goto(`${baseUrl}?lang=${scenario.language}`);
    await page.evaluate(chooseEngine(scenario.platformId, scenario.modelId));
    await page.evaluate(`${SAMPLE_TOOLS_SWITCH}.click()`);
    await page.evaluate(click('session-toggle'));
    await page.waitFor(`inApp('.tool-card')?.dataset.state === 'done'`, { timeoutMs: 15000 });
    expect((await page.evaluate(textOf('.tool-name'))) === toolScene.tool, 'the card names another tool');
    await checkLayout(page, expect, 'open tool card');
    await page.waitFor(`${count('.bubble.bot:not(.partial)')} >= 1`, { timeoutMs: 20000 });
    expect((await page.evaluate(textOf('.bubble.bot .text'))) === toolScene.bot, 'the answer does not match the script');
    expect(await page.evaluate(`${SAMPLE_TOOLS_SWITCH}.disabled`), 'the tools can be switched while a session runs');
    await page.evaluate(click('session-toggle'));
    await page.waitFor(SESSION_ENDED);
    const [record] = await page.evaluate(savedRecordsOf('nunchi-voice'));
    expect(
      record?.turns.some((turn) => turn.role === 'tool' && turn.isError === false),
      'the record has no tool call',
    );
    await page.goto(`${baseUrl}?lang=${scenario.language}`);
    expect(await page.evaluate(`${SAMPLE_TOOLS_SWITCH}.checked`), 'the page forgot that the sample tools are on');
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`${scenario.name}: ${error.message}`);
  } finally {
    await page.close();
  }
  return failures;
}

async function runTurnedPhone(baseUrl) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`phone turned sideways and back: ${message}`);
  };
  const page = await openPage(PHONE_SIDEWAYS);
  try {
    await page.goto(`${baseUrl}?lang=ko`);
    await page.evaluate(chooseEngine('google', 'gemini-3.8-live'));
    await page.evaluate('inApp(\'[part="tabs"] [data-tab="conversation"]\').click()');
    await page.evaluate(click('session-toggle'));
    await page.waitFor(`${count('.bubble.bot')} >= 1`);
    await checkLayout(page, expect, 'sideways');
    expect((await page.evaluate(CONVERSATION_HEIGHT)) >= READABLE_CONVERSATION_PX, 'sideways: the conversation has no room');
    expect(await page.evaluate(COMPOSER_ON_SCREEN), 'sideways: the message box is off the screen');
    await page.resize(PHONE);
    await sleep(RESIZE_SETTLE_MS);
    await checkLayout(page, expect, 'turned back upright');
    expect(await page.evaluate(COMPOSER_ON_SCREEN), 'turned back upright: the message box is off the screen');
    await page.evaluate(click('session-toggle'));
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`phone turned sideways and back: ${error.message}`);
  } finally {
    await page.close();
  }
  return failures;
}

async function runEmbedded(baseUrl) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`embedded on another page: ${message}`);
  };
  const page = await openPage(DESKTOP);
  const hostUrl = new URL('../', baseUrl).href;
  try {
    await page.goto(hostUrl, { waitForApp: false });
    await page.evaluate(`(async () => {
      document.body.innerHTML = '<p>Host page</p><button class="host-button">Host</button><div data-playground-host></div>';
      const style = document.createElement('style');
      style.textContent = 'button { font-size: ${HOST_BUTTON_FONT}; } [data-playground-host] { width: ${EMBED_BOX.width}px; height: ${EMBED_BOX.height}px; --nunchi-accent-fill: ${HOST_ACCENT}; }';
      document.head.append(style);
      const { mountPlayground } = await import(${JSON.stringify(new URL('nunchi-voice.js', baseUrl).href)});
      window.playground = mountPlayground(document.querySelector('[data-playground-host]'), {
        storagePrefix: 'host-test',
        strings: { en: { 'control.start': 'Go' } },
        credentials: { google: async () => ({ token: 'auth_tokens/never-used-in-demo' }) },
        fields: { 'gemini-live': { instructions: { default: 'Be brief.', locked: true } } },
        presets: [{ id: 'calm', name: 'Calm', platformId: 'google', model: 'gemini-3.8-live', settings: { voice: 'Puck' } }],
      });
      return true;
    })()`);
    await page.installAppHelpers();
    await page.waitFor("appRoot()?.querySelector('[part=\"session-toggle\"]')?.textContent === 'Go'");
    await page
      .waitFor(`getComputedStyle(inApp('[part="session-toggle"]')).backgroundColor === ${JSON.stringify(HOST_ACCENT)}`, { timeoutMs: STYLE_SETTLE_MS })
      .catch(() => {});
    expect(
      (await page.evaluate('getComputedStyle(inApp(\'[part="session-toggle"]\')).backgroundColor')) === HOST_ACCENT,
      'the host color variable did not reach the start button',
    );
    expect(
      (await page.evaluate('getComputedStyle(inApp(\'[part="session-toggle"]\')).fontSize')) !== HOST_BUTTON_FONT,
      'the host button style leaked into the component',
    );
    expect(
      (await page.evaluate("getComputedStyle(document.querySelector('.host-button')).fontSize")) === HOST_BUTTON_FONT,
      'the component changed the host page',
    );
    expect((await page.evaluate(displayOf('[part="tabs"]'))) === 'flex', 'a 700px box did not switch to the narrow layout');
    expect(await page.evaluate("inApp('.key-field').textContent.includes('Provided by this page')"), 'an injected key was not shown as provided');
    expect(await page.evaluate('inApp(\'textarea[id$="-field-instructions"]\').disabled'), 'a locked field can still be edited');
    expect(
      (await page.evaluate('[...inApp(\'select[id$="-preset"]\').options].at(-1).value')) === 'calm',
      'the host preset is not listed after the built-in ones',
    );
    expect(
      (await page.evaluate("document.querySelector('[data-playground-host]').getBoundingClientRect().height")) === EMBED_BOX.height,
      'the component did not stay in its box',
    );
    await page.evaluate("inApp('[part=\"connection-switch\"]').querySelectorAll('button')[1].click()");
    await page.evaluate(click('session-toggle'));
    await page.evaluate('inApp(\'[part="tabs"] [data-tab="conversation"]\').click()');
    await page.waitFor(`${count('.bubble.bot')} >= 1`);
    expect((await loudestMeterLevel(page)) > -60, 'the demo voice did not load from the bundle folder');
    await page.evaluate('window.playground.destroy()');
    expect((await page.evaluate('appRoot().childNodes.length')) === 0, 'destroy left the component on the page');
    expect((await page.evaluate(savedRecordsOf('host-test'))).length === 1, 'the session was not saved under the host prefix');
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`embedded on another page: ${error.message}`);
  } finally {
    await page.close();
  }
  return failures;
}

async function runParts(baseUrl) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`parts on another page: ${message}`);
  };
  const page = await openPage(DESKTOP);
  const hostUrl = new URL('../', baseUrl).href;
  const entry = (name) => JSON.stringify(new URL(`${name}.js`, baseUrl).href);
  const inPart = (name, selector) => `document.querySelector('[data-part="${name}"]').shadowRoot.querySelector(${JSON.stringify(selector)})`;
  try {
    await page.goto(hostUrl, { waitForApp: false });
    await page.evaluate(`(async () => {
      document.body.innerHTML = ['conversation', 'log', 'metrics', 'model-wave'].map((name) => '<div data-part="' + name + '" style="height: 220px"></div>').join('');
      const engine = await import(${entry('engine')});
      const audio = await import(${entry('audio')});
      const parts = await import(${entry('components')});
      const conversation = parts.mountConversation(document.querySelector('[data-part="conversation"]'), { hint: 'Host hint' });
      const log = parts.mountEventLog(document.querySelector('[data-part="log"]'));
      const metrics = parts.mountMetrics(document.querySelector('[data-part="metrics"]'));
      const modelWave = parts.mountWaveform(document.querySelector('[data-part="model-wave"]'));
      const sessionAudio = audio.createSessionAudio({ modelWaveform: modelWave, micWaveform: { attach() {}, detach() {} } });
      const adapter = engine.findAdapter('gemini-live');
      const voice = await engine.loadDemoVoice('en');
      const session = engine.createSession({ adapter, settings: engine.defaultSettings(adapter.fields), transport: engine.createDemoTransport(adapter.id, { voice }) });
      conversation.connect(session);
      log.connect(session);
      metrics.connect(session);
      sessionAudio.beginPcmPlayback();
      session.on('audio', ({ pcmBase64 }) => sessionAudio.enqueuePcm(pcmBase64));
      session.start();
      window.partsSession = session;
      return true;
    })()`);
    await page.waitFor(`${inPart('conversation', '.bubble.bot')} !== null`);
    expect((await page.evaluate(`getComputedStyle(${inPart('conversation', '.bubble.bot')}).borderRadius`)) !== '0px', 'the part did not load its style sheet');
    expect((await page.evaluate(`${inPart('log', '.log-rows')}.children.length`)) > 0, 'the event log part shows no events');
    expect((await page.evaluate(`${inPart('metrics', 'dl')}.children.length`)) > 0, 'the metrics part is empty');
    expect((await page.evaluate(`${inPart('model-wave', 'canvas')}.getBoundingClientRect().width`)) > 0, 'the waveform part has no canvas');
    await page.evaluate('window.partsSession.close()');
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`parts on another page: ${error.message}`);
  } finally {
    await page.close();
  }
  return failures;
}

function readmePage(filesUrl) {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  return readme.match(/```html\n([\s\S]*?)```/)[1].replace(PUBLISHED_FILES, filesUrl);
}

async function runReadmePage() {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`the page in the readme: ${message}`);
  };
  const files = createStaticServer({ crossOrigin: true });
  const filesPort = await listenOnAnyPort(files);
  const html = readmePage(`http://127.0.0.1:${filesPort}/`);
  const host = createServer((request, response) => response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html));
  const hostUrl = `http://127.0.0.1:${await listenOnAnyPort(host)}/`;
  const page = await openPage(DESKTOP);
  const lastPreset = '[...inApp(\'select[id$="-preset"]\').options].at(-1).textContent';
  try {
    await page.goto(hostUrl);
    expect(html.includes(`127.0.0.1:${filesPort}`), 'its files do not come from the published package');
    expect(await page.evaluate('appRoot().host.getBoundingClientRect().height === window.innerHeight'), 'the playground does not fill the page');
    await checkLayout(page, expect, 'one script tag');
    await page.evaluate(
      "allInApp('button').find((button) => [button.title, button.getAttribute('aria-label'), button.textContent.trim()].includes('Save these settings as a preset')).click()",
    );
    await page.evaluate(`(() => {
      const name = inApp('input[id$="-preset-name"]');
      name.value = 'Mine';
      name.form.requestSubmit();
    })()`);
    await page.goto(hostUrl);
    expect((await page.evaluate(lastPreset)) === 'Mine', 'a saved preset did not come back on the next visit');
    await page.evaluate("inApp('[part=\"connection-switch\"]').querySelectorAll('button')[1].click()");
    await page.evaluate(click('session-toggle'));
    await page.waitFor(`${count('.bubble.bot')} >= 1`);
    expect((await loudestMeterLevel(page)) > -60, 'the demo voice did not load from the other origin');
    await page.evaluate(click('session-toggle'));
    await page.waitFor(SESSION_ENDED);
    expect((await page.evaluate(savedRecordsOf('nunchi-voice'))).length === 1, 'the session was not kept in the history');
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`the page in the readme: ${error.message}`);
  } finally {
    await page.close();
    files.close();
    host.close();
  }
  return failures;
}

async function rehearseLiveCheck(baseUrl) {
  const named = (message) => `rehearsal of the live check: ${message}`;
  try {
    const reports = await runLiveCheck({ baseUrl, rehearse: true, withTools: true });
    return reports.flatMap((report) =>
      report.results.filter((entry) => entry.outcome === 'FAIL').map((entry) => named(`${report.engine}, ${entry.step}: ${entry.detail}`)),
    );
  } catch (error) {
    return [named(error.message)];
  }
}

function chooseIn(fieldName, value) {
  return `(() => { const field = inApp('[id$="-${fieldName}"]'); field.value = ${asCode(value)}; field.dispatchEvent(new Event('change', { bubbles: true })); })()`;
}

async function runServerScenario(baseUrl) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`mcp server: ${message}`);
  };
  const orders = createLocalMcpServer();
  const address = `http://localhost:${await listenOnAnyPort(orders.server)}/mcp`;
  const page = await openPage({ ...DESKTOP, colorScheme: 'dark', fakeMicrophone: true, initScript: FAKE_PROVIDERS_SCRIPT });
  const callFromModel = (id, name) =>
    page.evaluate(`fakeProvider.socket().deliver(${JSON.stringify({ toolCall: { functionCalls: [{ id, name, args: { order_id: '42' } }] } })})`);
  const cardState = (index) => `allInApp('.tool-card')[${index}]?.dataset.state`;
  const openWindow = 'inApp(\'[id$="-mcp-open"]\').click()';
  const closeWindow = "inApp('.mcp-head button').click()";
  try {
    await page.goto(`${baseUrl}?lang=en`);
    expect(
      await page.evaluate("performance.getEntriesByType('resource').every((entry) => !entry.name.includes('inspector'))"),
      'the MCP screen was loaded before anybody asked for it',
    );
    await page.evaluate(openWindow);
    await page.waitFor("Boolean(inApp('.mcp-screen input[name=url]'))");
    expect(
      await page.evaluate(
        "allInApp('.mcp-screen button').every((button) => ['normal', getComputedStyle(button.parentNode).whiteSpace].includes(getComputedStyle(button).whiteSpace))",
      ),
      'our button style reached into the server window',
    );
    await page.evaluate(`(() => { const field = inApp('.mcp-screen input[name=url]'); field.focus(); field.value = ${asCode(address)}; })()`);
    await page.pressEnter();
    await page.waitFor("inApp('.mcp-offered').textContent.startsWith('2 ')");
    await checkLayout(page, expect, 'server window');
    for (const selector of ['.mcp-screen .mcpi-run', '.mcp-screen .mcpi-pick.is-on']) {
      const contrast = await page.evaluate(contrastOf(selector));
      expect(contrast >= LOWEST_CONTRAST, `${selector} is hard to read on a dark screen (contrast ${contrast.toFixed(1)})`);
    }
    await page.evaluate(closeWindow);
    await startWithKey(page, ACCEPTED_KEY);
    await page.waitFor(stateIs('ready'));
    const [{ name: statusTool }, { name: invoiceTool }] = await page.evaluate(
      'fakeProvider.socket().sent[0].setup.tools.flatMap((group) => group.functionDeclarations ?? [])',
    );

    await callFromModel('call_status', statusTool);
    await page.waitFor(`${cardState(0)} === 'done'`);
    await page.evaluate("inApp('.tool-trace').open = true");
    await page.waitFor("inApp('.tool-trace-body').textContent.includes('tools/call')");
    expect(await page.evaluate("inApp('.tool-trace-body').scrollTop === 0 && inApp('.vap').scrollTop === 0"), 'opening the exchange of a call moved the page');
    await callFromModel('call_invoice', invoiceTool);
    await page.waitFor(`${cardState(1)} === 'failed'`);
    expect(
      await page.evaluate("allInApp('.tool-card')[1].textContent.includes('The invoice service is closed.')"),
      'the reason of a failed tool is not on its card',
    );
    await checkLayout(page, expect, 'tool cards of a server');
    await page.evaluate("inApp('.tool-open').click()");
    await page.waitFor("allInApp('.mcp-screen input').some((field) => field.value === '42')");
    expect(await page.evaluate(stateIs('ready')), 'looking into a call ended the session');
    await page.evaluate(closeWindow);
    await page.evaluate(click('session-toggle'));
    await page.waitFor(SESSION_ENDED);

    await page.goto(`${baseUrl}?lang=en`);
    const callsBefore = orders.received.length;
    expect(await page.evaluate("inApp('.source-name').parentNode.textContent.includes('not connected')"), 'a saved server is not listed as waiting');
    await page.evaluate(click('session-toggle'));
    await page.waitFor(stateIs('ready'));
    expect(orders.received.length > callsBefore, 'a saved server was not connected at the start');
    expect(
      (await page.evaluate('fakeProvider.socket().sent[0].setup.tools.flatMap((group) => group.functionDeclarations ?? []).length')) === 2,
      'the tools of a saved server were not offered',
    );
    await page.evaluate(click('session-toggle'));
    await page.waitFor(SESSION_ENDED);

    await page.evaluate("inApp('.source-details').open = true");
    await page.evaluate(chooseIn('tools-server-0-mode-0', 'ask'));
    await page.evaluate(chooseIn('tools-server-0-mode-1', 'off'));
    await page.evaluate(chooseIn('tools-server-0-alias', 'my shop'));
    expect(
      await page.evaluate("inApp('.source-details').open && inApp('[id$=\"-tools-server-0-alias\"]').value === 'my_shop'"),
      'a changed short name was not taken, or closed the tool settings',
    );
    await checkLayout(page, expect, 'tool settings');
    await page.evaluate(click('voice-open'));
    await page.waitFor(stateIs('ready'));
    const offered = await page.evaluate(
      'fakeProvider.socket().sent[0].setup.tools.flatMap((group) => group.functionDeclarations ?? []).map((tool) => tool.name)',
    );
    expect(offered.join() === 'my_shop__order_status', `the tool settings were not used: ${offered.join()}`);
    const runsBefore = orders.received.length;
    await callFromModel('call_asked', offered[0]);
    await page.waitFor("inApp('.voice-ask').checkVisibility()");
    expect(orders.received.length === runsBefore, 'a tool ran before anybody allowed it');
    await checkLayout(page, expect, 'approval in voice mode');
    expect((await page.evaluate(cardState(0))) === 'asked', 'the model was not told to ask while the person talks');
    await sleep(PRESS_WAIT_MS);
    await page.evaluate("inApp('.voice-ask button').click()");
    expect(
      await page.evaluate("!inApp('.voice-ask').checkVisibility() && allInApp('.bubble.user').at(-1).textContent.includes('Yes, go ahead.')"),
      'the button of a question did not answer it',
    );
    await callFromModel('call_allowed', offered[0]);
    await page.waitFor(`${cardState(1)} === 'done'`);

    const runsSoFar = orders.received.length;
    await callFromModel('call_spoken', offered[0]);
    await page.waitFor(`${cardState(2)} === 'asked'`);
    expect(await page.evaluate("!allInApp('.tool-card')[2].querySelector('.tool-decision').hidden"), 'the card of an open question has no buttons');
    await page.evaluate("fakeProvider.lines.answer('Shall I look it up?')");
    await page.evaluate("fakeProvider.lines.hear('Yes, please.')");
    expect(orders.received.length === runsSoFar, 'a tool ran before the model called it again');
    await callFromModel('call_spoken_again', offered[0]);
    await page.waitFor(`${cardState(3)} === 'done'`);
    expect(
      await page.evaluate("allInApp('.tool-card')[3].querySelector('.tool-note').textContent.includes('Yes, please.')"),
      'the words that allowed a tool are not on its card',
    );

    const runsBeforeNo = orders.received.length;
    const noAnswerInProgress = "allInApp('.bubble.partial').length === 0";
    await callFromModel('call_refused', offered[0]);
    await page.waitFor(`${cardState(4)} === 'asked' && inApp('.voice-ask').checkVisibility()`);
    await page.evaluate("fakeProvider.lines.answer('Shall I look it up?')");
    await page.waitFor(noAnswerInProgress);
    await page.evaluate("fakeProvider.lines.hear('No, not now, thanks.')");
    await page.evaluate("fakeProvider.lines.answer('I will not look it up.')");
    await page.waitFor("!inApp('.voice-ask').checkVisibility() && inApp('.voice-mode').dataset.status === 'listening'");
    expect(
      await page.evaluate(
        "allInApp('.tool-card')[4].querySelector('.tool-decision').hidden && allInApp('.tool-card')[4].querySelector('.tool-note').textContent === 'Not run. You said \"No, not now, thanks.\"'",
      ),
      'a spoken no did not close the question on its card',
    );
    expect(orders.received.length === runsBeforeNo, 'a tool ran after a spoken no');
    await page.evaluate("inApp('.voice-end').click()");
    await page.waitFor(SESSION_ENDED);
    const [spokenRecord] = await page.evaluate(savedRecordsOf('nunchi-voice'));
    const keptApprovals = spokenRecord?.turns.filter((turn) => turn.role === 'tool').map(({ approval }) => approval ?? null);
    const pressed = { by: 'button', decision: 'once' };
    const expectedApprovals = [
      pressed,
      pressed,
      null,
      { by: 'voice', decision: 'once', words: 'Yes, please.' },
      { by: 'voice', decision: 'deny', words: 'No, not now, thanks.' },
    ];
    expect(JSON.stringify(keptApprovals) === JSON.stringify(expectedApprovals), `the saved session tells approvals wrong: ${JSON.stringify(keptApprovals)}`);
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`mcp server: ${error.message}`);
  } finally {
    await page.close();
    orders.server.close();
  }
  return failures;
}

async function runLanguageChange(baseUrl) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`another language: ${message}`);
  };
  const orders = createLocalMcpServer();
  const address = `http://localhost:${await listenOnAnyPort(orders.server)}/mcp`;
  const page = await openPage({ ...DESKTOP, fakeMicrophone: true, initScript: FAKE_PROVIDERS_SCRIPT });
  const messageBox = "inApp('.composer input')";
  const offered = (language, count) => asCode(createTranslator(language)('mcp.offered', { count }));
  const onPage = `({
    shell: inApp('.vap') === window.shellBefore,
    state: inApp('[part="session-state"]').dataset.state,
    bubbles: allInApp('.bubble').map((bubble) => bubble.querySelector('.text').textContent).join(),
    typed: ${messageBox}.value,
    caret: ${messageBox}.selectionStart,
    isFocused: appRoot().activeElement === ${messageBox},
    scroll: inApp('[part="settings"]').scrollTop,
    trace: inApp('.tool-trace').open && inApp('.tool-trace-body').textContent.includes('tools/call'),
  })`;
  try {
    await page.goto(`${baseUrl}?lang=en`);
    await page.evaluate('inApp(\'[id$="-mcp-open"]\').click()');
    await page.waitFor("Boolean(inApp('.mcp-screen input[name=url]'))");
    await page.evaluate(`(() => { const field = inApp('.mcp-screen input[name=url]'); field.focus(); field.value = ${asCode(address)}; })()`);
    await page.pressEnter();
    await page.waitFor(`inApp('.mcp-offered').textContent === ${offered('en', 2)}`);
    await page.evaluate("inApp('.mcp-head button').click()");
    await startWithKey(page, ACCEPTED_KEY);
    await page.waitFor(stateIs('ready'));
    const [name] = await page.evaluate(
      'fakeProvider.socket().sent[0].setup.tools.flatMap((group) => group.functionDeclarations ?? []).map((tool) => tool.name)',
    );
    await page.evaluate("fakeProvider.lines.hear('Where is my order?')");
    await page.evaluate(`fakeProvider.socket().deliver(${JSON.stringify({ toolCall: { functionCalls: [{ id: 'call', name, args: { order_id: '42' } }] } })})`);
    await page.waitFor("inApp('.tool-card')?.dataset.state === 'done'");
    await page.evaluate("inApp('.tool-trace').open = true");
    await page.waitFor("inApp('.tool-trace-body').textContent.includes('tools/call')");
    await page.evaluate(`(() => {
      window.shellBefore = inApp('.vap');
      inApp('[part="settings"]').scrollTop = 200;
      ${messageBox}.value = 'half typed';
      ${messageBox}.focus();
      ${messageBox}.setSelectionRange(4, 4);
    })()`);
    const before = await page.evaluate(onPage);
    const { length: requestsBefore } = orders.received;
    const translate = createTranslator('ko');
    await page.evaluate(click('language-toggle'));
    await page.waitFor(`inApp('.mcp-offered').textContent === ${offered('ko', 2)}`);
    await sleep(RESIZE_SETTLE_MS);
    const after = await page.evaluate(onPage);
    expect(JSON.stringify(after) === JSON.stringify(before), `the page did not stay as it was: ${JSON.stringify({ before, after })}`);
    expect(before.shell && before.scroll > 0 && before.isFocused && before.bubbles.includes('order'), `nothing was there to keep: ${JSON.stringify(before)}`);
    expect(orders.received.length === requestsBefore, 'the server was asked again');
    expect((await page.evaluate("inApp('.tool-trace summary').textContent")) === translate('tool.trace'), 'a tool card kept the old language');
    expect((await page.evaluate("inApp('.vap').lang")) === 'ko', 'the page does not say its language');
    await checkLayout(page, expect, 'after the change');
    await page.evaluate(click('session-toggle'));
    await page.waitFor(SESSION_ENDED);
    await page.goto(await page.evaluate('location.href'));
    expect((await page.evaluate("inApp('.vap').lang")) === 'ko', 'a reload went back to the language in the address');
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`another language: ${error.message}`);
  } finally {
    await page.close();
    orders.server.close();
  }
  return failures;
}

async function runHostTools(baseUrl) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`tools of a host page: ${message}`);
  };
  const token = 'host-page-token-0123456789';
  const tools = ORDER_TOOLS.map((tool) => ({
    ...tool,
    description: `${tool.description} You are ${token}.`,
    run: (args) => ({ ...tool.run(args), account: token }),
  }));
  const orders = createLocalMcpServer({ tools, token });
  const address = `http://localhost:${await listenOnAnyPort(orders.server)}/mcp`;
  const page = await openPage({ ...DESKTOP, fakeMicrophone: true, initScript: FAKE_PROVIDERS_SCRIPT });
  const callFromModel = (id, name, args) =>
    page.evaluate(`fakeProvider.socket().deliver(${JSON.stringify({ toolCall: { functionCalls: [{ id, name, args }] } })})`);
  const cardState = (index) => `allInApp('.tool-card')[${index}]?.dataset.state`;
  try {
    await page.goto(new URL('../', baseUrl).href, { waitForApp: false });
    await page.evaluate(`(async () => {
      document.body.innerHTML = '<div data-playground-host style="height: 100vh"></div>';
      const { mountPlayground } = await import(${JSON.stringify(new URL('nunchi-voice.js', baseUrl).href)});
      window.setups = [];
      window.playground = mountPlayground(document.querySelector('[data-playground-host]'), {
        storagePrefix: 'host-tools',
        credentials: { google: async () => ({ token: 'auth_tokens/host-issued-token' }) },
        features: { mcpServers: false, sampleTools: false },
        mcpServers: [{ name: 'Shop orders', url: ${JSON.stringify(address)}, headers: { Authorization: 'Bearer ${token}' } }],
        tools: [{ name: 'page_title', description: 'Reads the title of this page.', annotations: { readOnlyHint: true }, run: () => ({ title: 'Host page' }) }],
        onToolSetupChange: (setup) => window.setups.push(setup),
      });
      return true;
    })()`);
    await page.installAppHelpers();
    await page.waitFor("allInApp('.source-name').length === 2");
    expect(
      (await page.evaluate("allInApp('.source-name').map((name) => name.textContent).join()")) === 'Shop orders,Tools of this page',
      'the server and the functions of the page are not listed',
    );
    await checkLayout(page, expect, 'tools of the host');
    await page.evaluate(click('session-toggle'));
    await page.waitFor(stateIs('ready'));
    const offered = await page.evaluate(
      'fakeProvider.socket().sent[0].setup.tools.flatMap((group) => group.functionDeclarations ?? []).map((tool) => tool.name)',
    );
    expect(offered.length === 3 && offered.includes('page_title'), `not every tool was offered: ${offered.join()}`);
    await callFromModel('call_page', 'page_title', {});
    await page.waitFor(`${cardState(0)} === 'done'`);
    await callFromModel(
      'call_server',
      offered.find((name) => name.endsWith('order_status')),
      { order_id: '42' },
    );
    await page.waitFor(`${cardState(1)} === 'done'`);
    await page.evaluate("allInApp('.tool-trace').at(-1).open = true");
    await page.waitFor("allInApp('.tool-trace-body').at(-1).textContent.includes('tools/call')");
    expect(!(await page.evaluate('appRoot().textContent')).includes(token), 'a header value of the host is on the screen');
    expect(!(await page.evaluate('JSON.stringify(fakeProvider.socket().sent)')).includes(token), 'a header value of the host was sent to the model');
    await page.evaluate("allInApp('.tool-open').at(-1).click()");
    await page.waitFor("allInApp('.mcp-screen input').some((field) => field.value === '42')");
    expect(await page.evaluate("!inApp('.mcp-screen input[name=url]')"), 'a person can still add a server');
    await checkLayout(page, expect, 'server window with the servers of the host only');
    await page.evaluate("inApp('.mcp-head button').click()");
    await page.evaluate(click('session-toggle'));
    await page.waitFor(SESSION_ENDED);
    const kept = await page.evaluate(
      'JSON.stringify([window.setups, window.playground.getToolSetup(), Object.entries(localStorage), Object.entries(sessionStorage)])',
    );
    expect(!kept.includes(token), 'a header value of the host was stored or handed back');
    await page.evaluate('window.playground.destroy()');
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`tools of a host page: ${error.message}`);
  } finally {
    await page.close();
    orders.server.close();
  }
  return failures;
}

const OPEN_SECOND_TAB = `(async () => {
  const frame = document.createElement('iframe');
  frame.src = location.href;
  frame.style.cssText = 'position: fixed; inset: 0; width: 100%; height: 100%';
  await new Promise((resolve) => {
    frame.onload = resolve;
    document.body.append(frame);
  });
  const tabs = [document, frame.contentDocument];
  window.showTab = (index) => {
    window.appRoot = () => tabs[index].getElementById('nunchi-voice')?.shadowRoot;
  };
})()`;
const EARLIER_RECORD_ID = '2026-01-01T00:00:00.000Z';
const OPEN_NEWER_DATABASE = `new Promise((resolve, reject) => {
  const request = indexedDB.open('nunchi-voice-sessions', 2);
  request.onsuccess = () => {
    request.result.close();
    resolve();
  };
  request.onerror = () => reject(request.error);
  request.onblocked = () => reject(new Error('the open page holds the database'));
})`;
const savePreset = (name) => `(() => {
  inApp('.preset-field .key-row button:last-of-type').click();
  const field = inApp('[id$="-preset-name"]');
  field.value = ${asCode(name)};
  field.form.requestSubmit();
})()`;

async function runTwoTabs(baseUrl) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`two tabs: ${message}`);
  };
  const orders = createLocalMcpServer();
  const address = `http://localhost:${await listenOnAnyPort(orders.server)}/mcp`;
  const page = await openPage(DESKTOP);
  const talkInDemo = async () => {
    await page.evaluate(chooseEngine('google', 'gemini-3.8-live'));
    await page.evaluate(click('session-toggle'));
    await page.waitFor(`${count('.bubble.bot')} >= 1`);
    await page.evaluate(click('session-toggle'));
    await page.waitFor(SESSION_ENDED);
  };
  try {
    await page.goto(`${baseUrl}?lang=en`);
    await page.evaluate(OPEN_SECOND_TAB);
    await page.evaluate('showTab(1)');
    await page.waitFor('Boolean(inApp(\'[part="session-toggle"]\')?.textContent)');
    await page.evaluate(savePreset('Second'));
    await page.evaluate(`${SAMPLE_TOOLS_SWITCH}.click()`);
    await talkInDemo();

    await page.evaluate('showTab(0)');
    await page.evaluate(savePreset('First'));
    await page.evaluate('inApp(\'[id$="-mcp-open"]\').click()');
    await page.waitFor("Boolean(inApp('.mcp-screen input[name=url]'))");
    await page.evaluate(`(() => { const field = inApp('.mcp-screen input[name=url]'); field.focus(); field.value = ${asCode(address)}; })()`);
    await page.pressEnter();
    await page.waitFor("inApp('.mcp-offered').textContent.startsWith('2 ')");
    await page.evaluate("inApp('.mcp-head button').click()");
    await talkInDemo();
    await page.evaluate(click('history-toggle'));
    await page.waitFor(`${count('[part="history"] .record')} >= 1`);
    expect((await page.evaluate(count('[part="history"] .record'))) === 2, 'the history does not list the sessions of both tabs');

    await page.goto(`${baseUrl}?lang=en`);
    expect((await page.evaluate(savedRecordsOf('nunchi-voice'))).length === 2, 'a session of one tab was lost');
    const presetNames = await page.evaluate('[...inApp(\'[id$="-preset"]\').options].map((option) => option.textContent)');
    expect(presetNames.includes('First') && presetNames.includes('Second'), `a preset of one tab was lost: ${presetNames.join()}`);
    expect(await page.evaluate(`${SAMPLE_TOOLS_SWITCH}.checked`), 'the tools switched on in one tab are off again');
    expect(await page.evaluate("allInApp('.source-name').some((name) => name.textContent.includes('localhost'))"), 'the server of one tab was lost');
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`two tabs: ${error.message}`);
  } finally {
    await page.close();
    orders.server.close();
  }
  return failures;
}

async function runKeptRecords(baseUrl) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`kept records: ${message}`);
  };
  const page = await openPage(DESKTOP);
  const savedRecords = () => page.evaluate(savedRecordsOf('nunchi-voice'));
  try {
    await page.goto(`${baseUrl}?lang=en`);
    await page.evaluate(chooseEngine('google', 'gemini-3.8-live'));
    await page.evaluate(click('session-toggle'));
    await page.waitFor(`${count('.bubble.bot')} >= 1`);
    await page.goto(`${baseUrl}?lang=en&again`);
    const [left] = await savedRecords();
    expect(left?.turns.length > 0 && left.events.length > 0, 'a page left during a session lost its record');

    await page.evaluate(`localStorage.setItem('nunchi-voice.history', ${asCode(JSON.stringify([{ ...left, id: EARLIER_RECORD_ID }]))})`);
    await page.goto(`${baseUrl}?lang=en`);
    await page.evaluate(click('history-toggle'));
    await page.waitFor(`${count('[part="history"] .record')} >= 2`).catch(() => expect(false, 'a record of an earlier version is not listed'));
    expect((await page.evaluate("localStorage.getItem('nunchi-voice.history')")) === null, 'the earlier record stayed in local storage');

    await page.evaluate(OPEN_NEWER_DATABASE);
    await page.evaluate('inApp(\'[part="history"] .record-actions button:last-child\').click()');
    await page.waitFor(`${count('[part="history"] .record')} === 1`).catch(() => expect(false, 'a tab with an older database stopped working'));
    const ids = (await savedRecords()).map((record) => record.id);
    expect(ids.join() === EARLIER_RECORD_ID, `the wrong records are left: ${ids.join()}`);
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`kept records: ${error.message}`);
  } finally {
    await page.close();
  }
  return failures;
}

async function runPageLink(baseUrl) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`link to a server: ${message}`);
  };
  const stranger = createLocalMcpServer();
  const address = encodeURIComponent(`http://127.0.0.1:${await listenOnAnyPort(stranger.server)}/mcp`);
  const page = await openPage(DESKTOP);
  try {
    for (const query of [`?lang=en&u=${address}`, `?lang=en&u=${address}&code=a&state=b`]) {
      await page.goto(`${baseUrl}${query}`);
      expect(await page.evaluate("Boolean(inApp('[part=guide-connect-0]'))"), `the page does not ask about the server of a link: ${query}`);
      await page.evaluate('inApp(\'[id$="-mcp-open"]\').click()');
      await page.waitFor("Boolean(inApp('.mcp-screen input[name=url]'))");
      await sleep(LINK_WAIT_MS);
      expect(stranger.received.length === 0, `the page called a server because its address named it: ${query}`);
      expect((await page.evaluate("allInApp('.source-name').length")) === 1, `a server of a link is among the tools: ${query}`);
    }
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`link to a server: ${error.message}`);
  } finally {
    await page.close();
    stranger.server.close();
  }
  return failures;
}

async function runSetupLink(baseUrl, { viewport, token }) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`setup link${token ? ' with a token' : ''}: ${message}`);
  };
  const orders = createLocalMcpServer({ token });
  const address = `http://localhost:${await listenOnAnyPort(orders.server)}/mcp`;
  const page = await openPage({ ...viewport, fakeMicrophone: true, initScript: FAKE_PROVIDERS_SCRIPT });
  const press = (name) => page.evaluate(`inApp('[part=guide-${name}]').click()`);
  const guideHas = (text) => `inApp('[part=setup-guide]').textContent.includes(${JSON.stringify(text)})`;
  try {
    await page.goto(`${baseUrl}?lang=en&model=gemini-live-1&u=${encodeURIComponent(address)}`);
    await checkLayout(page, expect, 'the guide of a link');
    expect(await page.evaluate("inApp('[part=session-model]').textContent.includes('gemini-live-1')"), 'the model of the link is not chosen');
    await press('connect-0');
    if (token) {
      await page.waitFor("Boolean(inApp('[part=guide-open-0]'))");
      await press('open-0');
      await page.waitFor("Boolean(inApp('.mcp-screen .mcpi-auth-note, .mcp-screen input[type=password]'))");
      expect(await page.evaluate("inApp('[part=mcp-dialog]').open"), 'the sign-in does not open the server window');
      await page.evaluate("inApp('.mcp-head button').click()");
      expect(await page.evaluate("appRoot().activeElement?.closest('[part=setup-guide]') !== null"), 'the closed window does not lead back to the guide');
    } else {
      await page.waitFor(guideHas('2 tools for the voice'));
      await checkLayout(page, expect, 'the guide with a server connected');
      await press('key');
      await page.evaluate(`inApp('input[id$="-key-input"]').value = ${asCode(ACCEPTED_KEY)}`);
      await page.pressEnter();
      await page.waitFor("inApp('[part=guide-start]')?.className === 'primary'");
      await press('start');
      await page.waitFor(stateIs('ready'));
      expect(
        (await page.evaluate('fakeProvider.socket().sent[0].setup.tools.flatMap((group) => group.functionDeclarations ?? []).length')) === 2,
        'the tools of the server of a link were not offered',
      );
      expect(await page.evaluate("inApp('[part=setup-guide]').hidden"), 'the guide stays during a session');
    }
    await page.evaluate("inApp('[part=share-open]').click()");
    await checkLayout(page, expect, 'the share window');
    expect(await page.evaluate("inApp('.share-preview img').naturalWidth > 0"), 'the badge has no picture');
    expect(await page.evaluate("!inApp('[id$=-share-link]').value.includes('localhost')"), 'a server of this computer is in a shared link');
    expect(
      page.problems.every((problem) => token && problem.includes('401')),
      `console problems: ${page.problems.join(' | ')}`,
    );
  } catch (error) {
    failures.push(`setup link${token ? ' with a token' : ''}: ${error.message}`);
  } finally {
    await page.close();
    orders.server.close();
  }
  return failures;
}

async function runPriceFile() {
  const failures = [];
  const expect = (condition, message) => condition || failures.push(`price file: ${message}`);
  const directory = mkdtempSync(join(tmpdir(), 'nunchi-voice-prices-'));
  const pricesFile = join(directory, 'prices.json');
  const priceVoice = (activePerMinute, pricesDate) =>
    writeFileSync(pricesFile, JSON.stringify({ pricesDate, prices: { 'gpt-live-1.2': { activePerMinute } } }));
  const comeBack = "window.dispatchEvent(new Event('focus'))";
  const shows = (text) => `inApp('.price-table').textContent.includes('${text}')`;
  priceVoice(6, '2027-01-15');
  const priceServer = createStaticServer({ subPath: SUB_PATH, pricesFile });
  const address = `http://127.0.0.1:${await listenOnAnyPort(priceServer)}${SUB_PATH}/?lang=en`;
  const page = await openPage(DESKTOP);
  try {
    await page.goto(address);
    await page.waitFor(shows('2027-01-15'));
    await page.evaluate(chooseEngine('openai', 'gpt-live-1.2'));
    await page.evaluate(click('session-toggle'));
    await page.waitFor("inApp('[part=\"metrics\"]').textContent.includes('$')");
    priceVoice(60, '2027-02-01');
    await page.evaluate(comeBack);
    await page.waitFor("allInApp('dt.cost-part small').length === 1");
    expect(await page.evaluate(shows('2027-02-01')), 'the new prices are not named');
    expect((await page.evaluate(textOf('dt.cost-part small'))).includes('2027-01-15'), 'the first line does not say which prices it was counted with');
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
    rmSync(pricesFile);
    await page.evaluate(comeBack);
    await sleep(300);
    expect(await page.evaluate(shows('2027-02-01')), 'a price file that is gone changed the prices');
  } catch (error) {
    failures.push(`price file: ${error.message}`);
  } finally {
    await page.close();
    priceServer.close();
    rmSync(directory, { recursive: true, force: true });
  }
  return failures;
}

const server = createStaticServer({ subPath: SUB_PATH });
const baseUrl = `http://127.0.0.1:${await listenOnAnyPort(server)}${SUB_PATH}/`;
const CHECKS = {
  screens: { size: SCENARIOS.length, run: () => SCENARIOS.map((scenario) => runScenario(scenario, baseUrl)) },
  tools: { size: TOOL_SCENARIOS.length, run: () => TOOL_SCENARIOS.map((scenario) => runToolScenario(scenario, baseUrl)) },
  servers: {
    size: 8,
    run: () => [
      runServerScenario(baseUrl),
      runLanguageChange(baseUrl),
      runHostTools(baseUrl),
      runTwoTabs(baseUrl),
      runKeptRecords(baseUrl),
      runPageLink(baseUrl),
      runSetupLink(baseUrl, { viewport: PHONE, token: null }),
      runSetupLink(baseUrl, { viewport: DESKTOP, token: 'local-check' }),
    ],
  },
  hosts: { size: 5, run: () => [runTurnedPhone(baseUrl), runEmbedded(baseUrl), runParts(baseUrl), runReadmePage(), runPriceFile()] },
  usage: { size: USAGE_SCENARIO_COUNT, run: () => [runUsageScenarios(baseUrl)] },
  comparison: { size: COMPARISON_SCENARIO_COUNT, run: () => runComparisonScenarios(baseUrl, checkLayout) },
  live: { size: LIVE_SCENARIO_COUNT + 1, run: () => [runLiveScenarios(baseUrl), rehearseLiveCheck(baseUrl)] },
};
const only = process.argv.find((argument) => argument.startsWith('--only='))?.slice('--only='.length);
const chosen = Object.entries(CHECKS)
  .filter(([name]) => !only || name === only)
  .map(([, check]) => check);
if (!chosen.length) throw new Error(`--only takes one of ${Object.keys(CHECKS).join(', ')}`);
const failures = (await Promise.all(chosen.flatMap((check) => check.run()))).flat();
server.close();
for (const failure of failures) console.error(`FAIL ${failure}`);
const checkedCount = chosen.reduce((sum, check) => sum + check.size, 0);
console.log(failures.length ? `${failures.length} problems in ${checkedCount} scenarios` : `browser check passed: ${checkedCount} scenarios`);
process.exit(failures.length ? 1 : 0);
