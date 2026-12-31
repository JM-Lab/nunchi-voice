import { ACCEPTED_KEY, FAKE_PROVIDERS_SCRIPT, ISSUED_SECRETS } from './browser-fake-providers.js';
import { openPage, sleep } from './chrome.js';
import { SAVED_RECORDS, SAVED_USAGE, click, setField } from './playground-page.js';

const DESKTOP = { width: 1440, height: 900 };
const LAPTOP = { width: 1024, height: 768 };
const PHONE = { width: 390, height: 800, mobile: true, scale: 2 };
const SMALL_PHONE = { width: 360, height: 740, mobile: true, scale: 2 };
const SPOKEN_WORDS = 'Are you open on the weekend?';
const AUDIBLE_SAMPLE = 1000;
const RECORDING_MS = 2500;
const BETWEEN_STEPS_MS = 620;
const ANSWER_LIMIT_MS = 25_000;
const SCREEN_LIMIT_MS = 5000;
const TWO_PROFILES = [
  ['google', 'gemini-4-live'],
  ['openai', 'gpt-realtime-2.1'],
];

const SCRIPTED_RECOGNITION = `
  class ScriptedRecognition extends EventTarget {
    static available = async () => 'unavailable';
    start(track) {
      if (track?.kind !== 'audio') throw new Error('the recognition was started without the recorded track');
    }
    stop() {
      const result = Object.assign([{ transcript: ${JSON.stringify(SPOKEN_WORDS)} }], { isFinal: true });
      this.dispatchEvent(Object.assign(new Event('result'), { resultIndex: 0, results: [result] }));
      this.dispatchEvent(new Event('end'));
    }
    abort() {}
  }
  window.SpeechRecognition = ScriptedRecognition;`;

const IS_IDLE = "inApp('.compare .composer button[type=submit]').checkVisibility()";
const LANE_COUNT = "allInApp('.compare-lane').length";
const ANSWERS = "allInApp('.compare-lane').map((lane) => lane.querySelectorAll('.bubble.bot:not(.partial)').length).join()";
const DELAY_CELLS = "allInApp('.compare-table tbody tr').map((row) => row.querySelector('td').textContent)";
const compareButton = (iconPosition) => `allInApp('[part="screen-switch"] button')[${iconPosition}].click()`;
const KEPT_COMPARISONS = `(async () => {
  const answerOf = (request) => new Promise((resolve) => { request.onsuccess = () => resolve(request.result); });
  const database = await answerOf(indexedDB.open('nunchi-voice-comparisons'));
  const readAll = (tableName) => answerOf(database.transaction(tableName).objectStore(tableName).getAll());
  const [comparisons, clips] = [await readAll('comparisons'), await readAll('clips')];
  database.close();
  return { text: JSON.stringify([comparisons, { ...localStorage }]), clipSizes: clips.map(({ bytes }) => bytes.byteLength) };
})()`;

async function openComparison(page, { baseUrl, language }) {
  await page.goto(`${baseUrl}?lang=${language}`);
  await page.evaluate(compareButton(1));
  await page.waitFor("Boolean(inApp('.compare-head'))", { timeoutMs: SCREEN_LIMIT_MS });
}

async function addProfile(page, [platformId, modelId]) {
  const before = await page.evaluate(LANE_COUNT);
  await page.evaluate("allInApp('.compare-lanes-area button.primary, .compare-tabs button:last-child').find((button) => button.checkVisibility()).click()");
  await page.evaluate(setField('profile-platform', platformId, 'change'));
  await page.evaluate(setField('profile-model', modelId, 'change'));
  return { confirm: () => page.evaluate("inApp('.profile-form').requestSubmit()"), isAdded: () => page.waitFor(`${LANE_COUNT} === ${before + 1}`) };
}

async function addProfiles(page, profiles) {
  for (const profile of profiles) {
    const { confirm, isAdded } = await addProfile(page, profile);
    await confirm();
    await isAdded();
  }
}

const typeQuestion = (text) => `(() => {
  const composer = inApp('.compare .composer');
  composer.querySelector('input').value = ${JSON.stringify(text)};
  composer.querySelector('input').dispatchEvent(new Event('input'));
  composer.requestSubmit();
})()`;

const SHARES = "allInApp('.split-handle').map((handle) => handle.getAttribute('aria-valuenow'))";
const heightOf = (selector) => `inApp('${selector}').getBoundingClientRect().height`;

async function dragHandle(page, scope, distance) {
  const at = await page.evaluate(`(() => {
    const { x, y, width, height } = inApp('${scope} > .split-handle').getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  })()`);
  await page.dragMouse(at, at.y + distance);
}

async function resizeBottom({ page, expect }) {
  for (const [scope, part, distance] of [
    ['.compare-lane-main', '.compare-debug', 60],
    ['.compare-scroll', '.compare-report', -60],
  ]) {
    const before = await page.evaluate(heightOf(part));
    await dragHandle(page, scope, distance);
    const change = (await page.evaluate(heightOf(part))) - before;
    expect(Math.abs(change + distance) < 8, `dragging the edge of ${part} by ${distance} changed its height by ${change}`);
  }
}

async function demoComparison({ page, expect, checkLayout, baseUrl, viewport }) {
  await openComparison(page, { baseUrl, language: 'ko' });
  await page.evaluate('allInApp(\'[part="connection-switch"] button\')[1].click()');
  await checkLayout(page, expect, 'empty comparison');
  const dialog = await addProfile(page, TWO_PROFILES[0]);
  await checkLayout(page, expect, 'profile dialog');
  expect(
    await page.evaluate("inApp('.profile-actions').getBoundingClientRect().bottom <= window.innerHeight"),
    'the buttons of the profile dialog are off the screen',
  );
  await page.evaluate(setField('profile-field-silenceDurationMs', String(BETWEEN_STEPS_MS), 'change'));
  await dialog.confirm();
  await dialog.isAdded();
  expect(
    await page.evaluate("inApp('.compare-lane-body') === inApp('.compare-lane-body').getRootNode().activeElement"),
    'the added lane did not get the focus',
  );
  await addProfiles(page, TWO_PROFILES.slice(1));
  const markedTabs = await page.evaluate('allInApp(\'.compare-tab[aria-pressed="true"]\').map((tab) => tab.textContent)');
  expect(
    markedTabs.every((name) => name === TWO_PROFILES[1][1]),
    `the tab of another profile is marked: ${markedTabs}`,
  );
  await page.evaluate(typeQuestion(SPOKEN_WORDS));
  await page.waitFor("inApp('.compare-lane[data-phase=\"answering\"]')?.querySelector('.bubble.bot') !== null");
  await checkLayout(page, expect, 'answering');
  const bottomParts = await page.evaluate("[...allInApp('.compare-debug'), inApp('.compare-report')].map((part) => part.open && part.checkVisibility())");
  expect(
    bottomParts.every((isShown) => isShown === !viewport.mobile),
    `the events and results are shown wrongly while a model answers: ${bottomParts}`,
  );
  expect(
    await page.evaluate("inApp('.compare .composer-area').getBoundingClientRect().bottom <= window.innerHeight + 1"),
    'the question box is off the screen',
  );
  await page.waitFor(IS_IDLE, { timeoutMs: ANSWER_LIMIT_MS });
  expect((await page.evaluate(ANSWERS)) === '1,1', 'not every profile answered');
  const lastLaneIsShown = "allInApp('.compare-lane').at(-1).getBoundingClientRect().left < window.innerWidth / 2";
  await page.waitFor(lastLaneIsShown, { timeoutMs: 3000 }).catch(() => expect(false, 'the answering lane did not come into view'));
  expect(
    await page.evaluate("allInApp('.compare-debug').every((debug) => debug.open && debug.checkVisibility())"),
    'the events did not open after the answers',
  );
  expect(await page.evaluate("inApp('.compare-report').open"), 'the results did not open after the answers');
  expect(
    await page.evaluate("inApp('.compare-report').getBoundingClientRect().top >= inApp('.compare-lanes').getBoundingClientRect().bottom"),
    'the script and the results are not under the lanes',
  );
  await checkLayout(page, expect, 'events and results');
  expect(
    (await page.evaluate(DELAY_CELLS)).every((text) => Number.parseFloat(text) > 0),
    'a delay is missing from the results',
  );
  if (!viewport.mobile) await resizeBottom({ page, expect });
  const shares = await page.evaluate(SHARES);
  await openComparison(page, { baseUrl, language: 'ko' });
  expect((await page.evaluate(ANSWERS)) === '1,1', 'the answers are gone after a reload');
  expect((await page.evaluate(SHARES)).join() === shares.join(), 'the sizes are gone after a reload');
}

async function enterKeyFor(page, platformName) {
  await page.waitFor(`inApp('[part="key-dialog"]').open && inApp('[part="key-dialog"] h2').textContent.includes(${JSON.stringify(platformName)})`, {
    timeoutMs: SCREEN_LIMIT_MS,
  });
  await page.evaluate(`inApp('input[id$="-key-input"]').value = ${JSON.stringify(ACCEPTED_KEY)}`);
  await page.pressEnter();
}

async function answerSpokenQuestion(page, position) {
  await page.waitFor(`allInApp('.compare-lane')[${position}].dataset.phase === 'answering'`, { timeoutMs: ANSWER_LIMIT_MS });
  await page.waitFor(position === 0 ? `fakeProvider.socket()?.loudestMicSample > ${AUDIBLE_SAMPLE}` : 'fakeProvider.microphoneArrived');
  await sleep(RECORDING_MS);
  await page.evaluate("fakeProvider.lines.hear('Are you open at the weekend?')");
  await page.evaluate("fakeProvider.lines.answer('Yes, on Saturday.')");
}

async function recordedQuestion({ page, expect, checkLayout, baseUrl }) {
  await openComparison(page, { baseUrl, language: 'en' });
  await addProfiles(page, TWO_PROFILES);
  await page.evaluate('inApp(\'[part="compare-record"]\').click()');
  await page.waitFor("inApp('.compare-heard').checkVisibility()");
  await checkLayout(page, expect, 'recording');
  await sleep(RECORDING_MS);
  await page.evaluate('inApp(\'[part="compare-record"]\').click()');
  await page.waitFor(`inApp('.compare .composer input').value === ${JSON.stringify(SPOKEN_WORDS)}`);
  await page.evaluate("inApp('.compare .composer').requestSubmit()");
  await enterKeyFor(page, 'Google');
  await enterKeyFor(page, 'OpenAI');
  await answerSpokenQuestion(page, 0);
  await answerSpokenQuestion(page, 1);
  await page.waitFor(IS_IDLE, { timeoutMs: ANSWER_LIMIT_MS });
  expect((await page.evaluate(ANSWERS)) === '1,1', 'not every profile answered the recording');
  expect(
    (await page.evaluate(DELAY_CELLS)).every((text) => Number.parseFloat(text) > 0),
    'the delay after a recording was not measured',
  );
  expect(await page.evaluate("inApp('.compare-lane').textContent.includes('Heard: Are you open at the weekend?')"), 'what the model heard is not shown');
  await checkLayout(page, expect, 'answers to a recording');
  await page.evaluate("inApp('.compare-section-head button').click()");
  await answerSpokenQuestion(page, 0);
  await answerSpokenQuestion(page, 1);
  await page.waitFor(IS_IDLE, { timeoutMs: ANSWER_LIMIT_MS });
  expect((await page.evaluate('allInApp(\'select[id$="-comparison-run"] option\').length')) === 2, 'running again did not keep both runs');
  expect((await page.evaluate('fakeProvider.sockets.length')) === 2, 'running again did not start a new connection');
  const kept = await page.evaluate(KEPT_COMPARISONS);
  expect(kept.clipSizes.length === 1 && kept.clipSizes[0] > 0, `the recording was not kept once: ${kept.clipSizes.join()}`);
  expect(![ACCEPTED_KEY, ...ISSUED_SECRETS].some((secret) => kept.text.includes(secret)), 'a key or token was kept with the comparison');
  await page.evaluate(compareButton(0));
  expect(await page.evaluate('fakeProvider.sockets.every((socket) => socket.closed)'), 'leaving Compare left a connection open');
  await page.evaluate(click('history-toggle'));
  await page.waitFor('allInApp(\'[part="history"] .record\').length === 0');
  const usage = await page.evaluate(SAVED_USAGE);
  const [sessionCount, runCount, laneCount] = ['sessionId', 'groupId', 'laneId'].map((idName) => new Set(usage.map((row) => row[idName])).size);
  expect(sessionCount === 4 && runCount === 2 && laneCount === 2, `the usage of ${sessionCount} sessions, ${runCount} runs and ${laneCount} profiles was kept`);
  expect((await page.evaluate(SAVED_RECORDS)).length === 0, 'a session of a comparison is in the history');
}

const SCENARIOS = [
  { name: 'compare in the demo on a phone', run: demoComparison, viewport: PHONE },
  { name: 'compare in the demo on a small phone', run: demoComparison, viewport: SMALL_PHONE },
  { name: 'compare in the demo on a laptop', run: demoComparison, viewport: LAPTOP },
  { name: 'compare with a recorded question', run: recordedQuestion, viewport: DESKTOP },
];

async function runScenario({ name, run, viewport }, { baseUrl, checkLayout }) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`${name}: ${message}`);
  };
  const page = await openPage({ ...viewport, fakeMicrophone: true, initScript: `${FAKE_PROVIDERS_SCRIPT}${SCRIPTED_RECOGNITION}` });
  try {
    await run({ page, expect, checkLayout, baseUrl, viewport });
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
  } finally {
    await page.close();
  }
  return failures;
}

export const COMPARISON_SCENARIO_COUNT = SCENARIOS.length;
export const runComparisonScenarios = (baseUrl, checkLayout) => SCENARIOS.map((scenario) => runScenario(scenario, { baseUrl, checkLayout }));
