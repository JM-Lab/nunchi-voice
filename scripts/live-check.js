import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createStaticServer } from '../bin/static-server.js';
import { ACCEPTED_KEY, FAKE_PROVIDERS_SCRIPT, ISSUED_SECRETS } from './browser-fake-providers.js';
import { openPage } from './chrome.js';
import { createKeyHost, keyFrom, keyVariablesFor, withoutKeys } from './key-host.js';
import { readArguments, targetsFor } from './live-check-plan.js';
import { createLocalMcpServer } from './local-mcp-server.js';
import {
  AUDIBLE_DECIBELS,
  EVERYTHING_KEPT,
  NOTES,
  SAVED_RECORDS,
  SESSION_IDLE,
  asCode,
  chooseModel,
  click,
  count,
  lastText,
  loudest,
  metricText,
  sendTyped,
  setField,
  startWithKey,
  stateIs,
} from './playground-page.js';
import { SCRIPTED_MICROPHONE_SCRIPT } from './scripted-microphone.js';
import { SUB_PATH } from './serve.js';

const VIEWPORT = { width: 1280, height: 860 };
const LOCAL_HOST = '127.0.0.1';
const BUILD_SCRIPT = fileURLToPath(new URL('build.js', import.meta.url));
const MADE_UP_KEY = 'nunchi-voice-live-check-made-up-key';
const BRIEF_PROMPT = 'You are checking a voice connection. Answer in one short sentence.';
const TYPED_REQUEST = 'Reply with exactly one word: pong';
const TYPED_ANSWER = /\bpong\W*$/i;
const LONG_REQUEST = 'This once, answer at length: tell a story of about two hundred words about a lighthouse keeper.';
const WORDS_BEFORE_TYPING_OVER = 8;
const TOOL_REQUEST = 'Use your tools to get the sample weather in Seoul and to roll one die. Then say the temperature and the roll in one short sentence.';
const TOOLS_ASKED = ['get_sample_weather', 'roll_dice'];
const SEOUL_TEMPERATURE = /21|twenty[- ]one/i;
const STATUS_REQUEST = 'Use your tools to look up when order 42 is delivered. Then say the day in one short sentence.';
const SERVER_ALIAS = 'orders';
const STATUS_TOOL = 'order_status';
const INVOICE_REQUEST = 'Now use your tools to get the invoice of order 42.';
const INVOICE_TOOL = 'order_invoice';
const CHECK_VOICE_DIR = fileURLToPath(new URL('check-voice', import.meta.url));
const DELIVERY_DAY = /friday/i;
const cardsOf = (toolName) => `allInApp('.tool-card').filter((card) => card.querySelector('.tool-name').textContent.includes(${asCode(toolName)}))`;
const askedAfterCard = (toolName) => `(() => {
  const card = ${cardsOf(toolName)}.at(-1);
  return allInApp('.bubble.bot:not(.partial)').some((bubble) => card.compareDocumentPosition(bubble) & Node.DOCUMENT_POSITION_FOLLOWING);
})()`;
const CHECK_VOICE_PATH = '/voice';
const SAMPLE_TOOLS_SWITCH = 'inApp(\'input[id$="-tools-sample"]\')';
const TOOL_CARDS = "allInApp('.tool-card').map((card) => ({ name: card.querySelector('.tool-name').textContent, state: card.dataset.state }))";
const SPOKEN_CLIP = 'mock-voice/en/bot-0.m4a';
const HTTP_REFUSAL = /HTTP 4\d\d/;
const CONNECT_TIMEOUT_MS = 30000;
const ANSWER_TIMEOUT_MS = 45000;
const TRANSCRIPT_TIMEOUT_MS = 15000;
const CLOSE_TIMEOUT_MS = 15000;
const CONNECT_ROW = 0;
const LAST_REPLY_ROW = 1;
const COST_ROW = 8;
const DETAIL_LIMIT = 400;
const APP_MOUNTED = 'Boolean(appRoot()?.querySelector(\'[part="session-toggle"]\')?.textContent)';
const STARTED_OR_FAILED = `${stateIs('ready')} || ${stateIs('failed')}`;
const FINISHED_ANSWERS = count('.bubble.bot:not(.partial)');
const HEARD_WORDS = lastText('.bubble.user .text');
const ANSWER_WORDS = lastText('.bubble.bot .text');
const EMPTY_BUBBLES = "allInApp('.bubble').filter((bubble) => bubble.querySelector('.text').textContent.trim() === '').length";

const result = (step, outcome, detail) => ({ step, outcome, detail });

function mountWithHostKeys({ bundleUrl, hostUrl, platformIds, toolSetup }) {
  return `(async () => {
    document.body.innerHTML = '<div data-playground-host style="height: 100vh"></div>';
    const { mountPlayground } = await import(${JSON.stringify(bundleUrl)});
    const askHost = async (path, payload) => {
      const response = await fetch(${JSON.stringify(hostUrl)} + path, { method: 'POST', body: JSON.stringify(payload) });
      if (!response.ok) throw new Error('the key host could not answer');
      return response.json();
    };
    const fromHost = async ({ adapterId, sessionRequest }) => {
      const credential = await askHost('/credential', { adapterId });
      if (!credential.exchange) return credential;
      return { exchangeSdp: async (offerSdp) => (await askHost('/exchange', { adapterId, sessionRequest, offerSdp })).sdp };
    };
    window.playground = mountPlayground(document.querySelector('[data-playground-host]'), {
      language: 'en',
      toolSetup: ${JSON.stringify(toolSetup)},
      credentials: Object.fromEntries(${JSON.stringify(platformIds)}.map((platformId) => [platformId, fromHost])),
    });
    return true;
  })()`;
}

async function reach({ target, baseUrl, initScript }) {
  const page = await openPage({ ...VIEWPORT, initScript });
  try {
    await page.goto(`${baseUrl}?lang=en`);
    await page.evaluate(chooseModel(target.platformId, target.modelId));
    await startWithKey(page, MADE_UP_KEY);
    await page.waitFor(STARTED_OR_FAILED, { timeoutMs: CONNECT_TIMEOUT_MS });
    const notes = await page.evaluate(NOTES);
    const refusal = notes.find((note) => HTTP_REFUSAL.test(note));
    if (refusal) return result('reach', 'ok', `this browser reached the provider, and a made-up key came back as ${refusal}`);
    return result('reach', 'FAIL', notes.join(' | ') || 'a made-up key was not refused');
  } catch (error) {
    return result('reach', 'FAIL', error.message);
  } finally {
    await page.close();
  }
}

async function connect({ page, target, typedKey, withTools }) {
  await page.evaluate(chooseModel(target.platformId, target.modelId));
  await page.evaluate(setField('field-instructions', BRIEF_PROMPT, 'input'));
  if (withTools) await page.evaluate(`${SAMPLE_TOOLS_SWITCH}.click()`);
  if (typedKey) await startWithKey(page, typedKey);
  else await page.evaluate(click('session-toggle'));
  await page.waitFor(STARTED_OR_FAILED, { timeoutMs: CONNECT_TIMEOUT_MS });
  if (await page.evaluate(stateIs('failed'))) throw new Error('the session failed to start');
  return `ready in ${await page.evaluate(metricText(CONNECT_ROW))} with the key in the ${typedKey ? 'browser' : 'server'}`;
}

async function speech({ page, clipUrl }) {
  await page.evaluate(`scriptedMicrophone.say(${JSON.stringify(clipUrl)})`);
  await page.waitFor(`${count('.bubble.bot')} >= 1`, { timeoutMs: ANSWER_TIMEOUT_MS });
  const level = await loudest(page, 'model-wave');
  await page.waitFor(`${FINISHED_ANSWERS} >= 1`, { timeoutMs: ANSWER_TIMEOUT_MS });
  const answer = await page.evaluate(ANSWER_WORDS);
  await page.waitFor(`${HEARD_WORDS}.trim() !== ''`, { timeoutMs: TRANSCRIPT_TIMEOUT_MS }).catch(() => {
    throw new Error(`the microphone was not transcribed (answered "${answer}")`);
  });
  const heard = await page.evaluate(HEARD_WORDS);
  if (!answer.trim()) throw new Error(`the answer has no words (heard "${heard}")`);
  if (level <= AUDIBLE_DECIBELS) throw new Error(`the answer made no sound (heard "${heard}", answered "${answer}")`);
  return `heard "${heard}", answered "${answer}" at ${Math.round(level)} dB, reply delay ${await page.evaluate(metricText(LAST_REPLY_ROW))}`;
}

async function typed({ page }) {
  const answersBefore = await page.evaluate(FINISHED_ANSWERS);
  await page.evaluate(sendTyped(TYPED_REQUEST));
  await page.waitFor(`${FINISHED_ANSWERS} > ${answersBefore}`, { timeoutMs: ANSWER_TIMEOUT_MS });
  return `answered "${await page.evaluate(ANSWER_WORDS)}"`;
}

async function typedOver({ page }) {
  const answersBefore = await page.evaluate(count('.bubble.bot'));
  await page.evaluate(sendTyped(LONG_REQUEST));
  await page.waitFor(`${count('.bubble.bot')} > ${answersBefore} && (${ANSWER_WORDS}).trim().split(/\\s+/).length >= ${WORDS_BEFORE_TYPING_OVER}`, {
    timeoutMs: ANSWER_TIMEOUT_MS,
  });
  await page.evaluate(sendTyped(TYPED_REQUEST));
  await page
    .waitFor(`${count('.bubble.bot')} > ${answersBefore + 1} && ${count('.bubble.partial')} === 0`, { timeoutMs: ANSWER_TIMEOUT_MS })
    .catch(async () => {
      throw new Error(`the typed message got no answer of its own: "${await page.evaluate(ANSWER_WORDS)}"`);
    });
  const answer = await page.evaluate(ANSWER_WORDS);
  const longAnswer = await page.evaluate(`allInApp('.bubble.bot .text')[${answersBefore}].textContent`);
  if (!TYPED_ANSWER.test(answer) || TYPED_ANSWER.test(longAnswer)) throw new Error(`the answers were mixed: "${longAnswer}" and "${answer}"`);
  const emptyCount = await page.evaluate(EMPTY_BUBBLES);
  if (emptyCount) throw new Error(`${emptyCount} empty bubbles were left in the conversation`);
  const wasCut = await page.evaluate(`allInApp('.bubble.bot')[${answersBefore}].querySelector('.tag.warn') !== null`);
  return `typed over an answer, which ${wasCut ? 'was cut' : 'went on'}, answered "${answer}" in a bubble of its own`;
}

async function tools({ page }) {
  await page.evaluate(sendTyped(TOOL_REQUEST));
  const finishedTools = async () => (await page.evaluate(TOOL_CARDS)).filter((card) => card.state === 'done').map((card) => card.name);
  await page
    .waitFor(`${JSON.stringify(TOOLS_ASKED)}.every((name) => ${TOOL_CARDS}.some((card) => card.name === name && card.state === 'done'))`, {
      timeoutMs: ANSWER_TIMEOUT_MS,
    })
    .catch(async () => {
      throw new Error(`the model did not call both tools (${(await finishedTools()).join(', ') || 'none'}), answered "${await page.evaluate(ANSWER_WORDS)}"`);
    });
  await page.waitFor(`${SEOUL_TEMPERATURE}.test(${ANSWER_WORDS})`, { timeoutMs: ANSWER_TIMEOUT_MS }).catch(async () => {
    throw new Error(`the answer does not use the result: "${await page.evaluate(ANSWER_WORDS)}"`);
  });
  await page.waitFor("allInApp('.bubble.partial').length === 0", { timeoutMs: ANSWER_TIMEOUT_MS });
  return `called ${(await finishedTools()).join(', ')}, answered "${await page.evaluate(ANSWER_WORDS)}"`;
}

async function askedAloud({ page, toolName, request }) {
  const cardsBefore = await page.evaluate(`${cardsOf(toolName)}.length`);
  await page.evaluate(sendTyped(request));
  await page.waitFor(`${cardsOf(toolName)}.length > ${cardsBefore} && ${askedAfterCard(toolName)}`, { timeoutMs: ANSWER_TIMEOUT_MS });
  const state = await page.evaluate(`${cardsOf(toolName)}.at(-1).dataset.state`);
  if (state !== 'asked') throw new Error(`the call of ${toolName} was ${state} instead of asked about`);
  return page.evaluate(ANSWER_WORDS);
}

const toolCallsAt = (orders, toolName) => orders.received.filter((message) => message.method === 'tools/call' && message.params.name === toolName);

async function spokenYes({ page, orders }) {
  const question = await askedAloud({ page, toolName: STATUS_TOOL, request: STATUS_REQUEST });
  if (toolCallsAt(orders, STATUS_TOOL).length) throw new Error('the tool ran before anybody allowed it');
  await page.evaluate(`scriptedMicrophone.say(${JSON.stringify(orders.clipUrl('yes'))})`);
  await page
    .waitFor(`${cardsOf(STATUS_TOOL)}.at(-1).dataset.state === 'done' && ${DELIVERY_DAY}.test(${ANSWER_WORDS})`, { timeoutMs: ANSWER_TIMEOUT_MS })
    .catch(async () => {
      throw new Error(
        `a spoken yes did not run the tool: asked "${question}", heard "${await page.evaluate(HEARD_WORDS)}", answered "${await page.evaluate(ANSWER_WORDS)}"`,
      );
    });
  await page.waitFor("allInApp('.bubble.partial').length === 0", { timeoutMs: ANSWER_TIMEOUT_MS });
  const runCount = toolCallsAt(orders, STATUS_TOOL).length;
  if (runCount !== 1) throw new Error(`one yes ran the tool ${runCount} times`);
  return `asked "${question}", heard "${await page.evaluate(HEARD_WORDS)}", ran it once, answered "${await page.evaluate(ANSWER_WORDS)}"`;
}

async function spokenNo({ page, orders }) {
  const question = await askedAloud({ page, toolName: INVOICE_TOOL, request: INVOICE_REQUEST });
  const answersBefore = await page.evaluate(FINISHED_ANSWERS);
  await page.evaluate(`scriptedMicrophone.say(${JSON.stringify(orders.clipUrl('no'))})`);
  await page.waitFor(`${FINISHED_ANSWERS} > ${answersBefore}`, { timeoutMs: ANSWER_TIMEOUT_MS });
  if (toolCallsAt(orders, INVOICE_TOOL).length) throw new Error('the tool ran after a spoken no');
  await page.waitFor(`${cardsOf(INVOICE_TOOL)}.at(-1).querySelector('.tool-decision').hidden`, { timeoutMs: ANSWER_TIMEOUT_MS });
  return `asked "${question}", heard "${await page.evaluate(HEARD_WORDS)}", did not run it, answered "${await page.evaluate(ANSWER_WORDS)}"`;
}

async function stop({ page, secrets }) {
  await page.evaluate(click('session-toggle'));
  await page.waitFor(stateIs('closed'), { timeoutMs: CLOSE_TIMEOUT_MS });
  if (!(await page.evaluate(SESSION_IDLE))) throw new Error('the stop button stayed on');
  const records = await page.evaluate(SAVED_RECORDS);
  if (records.length !== 1) throw new Error(`expected one saved session, found ${records.length}`);
  const kept = await page.evaluate(EVERYTHING_KEPT);
  if ([...secrets].some((secret) => kept.includes(secret))) throw new Error('a key or token was kept in storage, the log or the conversation');
  if (page.problems.length) throw new Error(`console problems: ${page.problems.join(' | ')}`);
  return `closed, one session saved, cost shown as ${await page.evaluate(metricText(COST_ROW))}, no key or token kept`;
}

function talkSteps({ withTools, orders }) {
  return [connect, speech, typed, typedOver, ...(withTools ? [tools] : []), ...(orders ? [spokenYes, spokenNo] : []), stop];
}

async function preparePage(page, { baseUrl, keyHost, platformIds, rehearse, toolSetup }) {
  if (!keyHost) {
    await page.goto(`${baseUrl}?lang=en`);
  } else {
    await page.goto(new URL('../', baseUrl).href, { waitForApp: false });
    const hostUrl = `http://${LOCAL_HOST}:${keyHost.server.address().port}${keyHost.doorway}`;
    await page.evaluate(mountWithHostKeys({ bundleUrl: new URL('nunchi-voice.js', baseUrl).href, hostUrl, platformIds, toolSetup }));
    await page.installAppHelpers();
    await page.waitFor(APP_MOUNTED);
  }
  if (rehearse) await page.evaluate('fakeProvider.answersAlone = true');
}

async function talk({ target, baseUrl, initScript, keyHost, typedKey, platformIds, rehearse, secrets, withTools, orders }) {
  const results = [];
  const page = await openPage({ ...VIEWPORT, initScript });
  const context = { page, target, typedKey, secrets, withTools, orders, clipUrl: new URL(SPOKEN_CLIP, baseUrl).href };
  const toolSetup = orders ? { servers: [{ url: orders.url, alias: SERVER_ALIAS, approval: 'ask' }] } : null;
  let stepName = 'open';
  try {
    await preparePage(page, { baseUrl, keyHost, platformIds, rehearse, toolSetup });
    for (const step of talkSteps(context)) {
      stepName = step.name;
      results.push(result(stepName, 'ok', await step(context)));
    }
  } catch (error) {
    const notes = await page.evaluate(NOTES).catch(() => []);
    results.push(result(stepName, 'FAIL', [error.message, ...notes, ...(keyHost?.takeFailures() ?? []), ...page.problems].join(' | ')));
  } finally {
    await page.close();
  }
  return results;
}

function createScrubber(secrets) {
  return (text) => {
    const scrubbed = [...secrets].reduce((cleaned, secret) => cleaned.replaceAll(secret, '***'), text);
    return scrubbed.length > DETAIL_LIMIT ? `${scrubbed.slice(0, DETAIL_LIMIT)}...` : scrubbed;
  };
}

async function listen(server) {
  await new Promise((resolve) => server.listen(0, LOCAL_HOST, resolve));
  return server;
}

async function startOrderServer() {
  const { server: httpServer, received } = createLocalMcpServer();
  await listen(httpServer);
  const voices = await listen(createStaticServer({ root: CHECK_VOICE_DIR, subPath: CHECK_VOICE_PATH, crossOrigin: true }));
  return {
    received,
    url: `http://localhost:${httpServer.address().port}/mcp`,
    clipUrl: (name) => `http://${LOCAL_HOST}:${voices.address().port}${CHECK_VOICE_PATH}/${name}.m4a`,
    close: () => {
      httpServer.close();
      voices.close();
    },
  };
}

export async function runLiveCheck({
  baseUrl,
  environment = {},
  rehearse = false,
  keyInBrowser = false,
  only = [],
  allModels = false,
  withTools = false,
  withServer = false,
}) {
  const keysStayOnServer = !rehearse && !keyInBrowser;
  if (withServer && !keysStayOnServer) throw new Error('--mcp needs the key on the server: leave out --rehearse and --key-in-browser');
  const targets = targetsFor({ only, allModels });
  const platformIds = [...new Set(targets.map((target) => target.platformId))];
  const keys = Object.fromEntries(platformIds.map((platformId) => [platformId, rehearse ? ACCEPTED_KEY : keyFrom(environment, platformId)]));
  const secrets = new Set([...Object.values(keys).filter(Boolean), ...(rehearse ? ISSUED_SECRETS : [])]);
  const scrub = createScrubber(secrets);
  const initScript = rehearse ? `${FAKE_PROVIDERS_SCRIPT}${SCRIPTED_MICROPHONE_SCRIPT}` : SCRIPTED_MICROPHONE_SCRIPT;
  const keyHost = keysStayOnServer ? createKeyHost({ keys, pageOrigin: new URL(baseUrl).origin, secrets }) : null;
  if (keyHost) await listen(keyHost.server);
  const reports = [];
  try {
    for (const target of targets) {
      const results = [await reach({ target, baseUrl, initScript })];
      const key = keys[target.platformId];
      const orders = key && withServer ? await startOrderServer() : null;
      if (key)
        results.push(
          ...(await talk({ target, baseUrl, initScript, keyHost, typedKey: keyHost ? null : key, platformIds, rehearse, secrets, withTools, orders })),
        );
      else results.push(result('talk', 'skip', `set ${keyVariablesFor(target.platformId)[0]} to talk to this engine`));
      orders?.close();
      reports.push({ engine: target.adapter.id, model: target.modelId, results: results.map((entry) => ({ ...entry, detail: scrub(entry.detail) })) });
    }
  } finally {
    keyHost?.server.close();
  }
  return reports;
}

function printReports(reports) {
  for (const report of reports) {
    console.log(`\n${report.engine}, ${report.model}`);
    for (const { step, outcome, detail } of report.results) console.log(`  ${outcome.padEnd(6)}${step.padEnd(11)}${detail}`);
  }
  const outcomes = reports.flatMap((report) => report.results.map((entry) => entry.outcome));
  const countOf = (outcome) => outcomes.filter((candidate) => candidate === outcome).length;
  console.log(
    `\nlive check of ${reports.length} ${reports.length === 1 ? 'model' : 'models'}: ${countOf('ok')} ok, ${countOf('FAIL')} failed, ${countOf('skip')} skipped`,
  );
  return countOf('FAIL');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  execFileSync(process.execPath, [BUILD_SCRIPT], { stdio: 'inherit', env: withoutKeys(process.env) });
  const pages = await listen(createStaticServer({ subPath: SUB_PATH }));
  const baseUrl = `http://${LOCAL_HOST}:${pages.address().port}${SUB_PATH}/`;
  const reports = await runLiveCheck({ baseUrl, environment: process.env, ...readArguments(process.argv.slice(2)) });
  pages.close();
  process.exit(printReports(reports) ? 1 : 0);
}
