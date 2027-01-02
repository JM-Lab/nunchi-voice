import { sleep } from './chrome.js';

const UNSAFE_IN_CODE = { '<': '\\u003C', '>': '\\u003E', '/': '\\u002F', '\u2028': '\\u2028', '\u2029': '\\u2029' };
export const asCode = (value) => JSON.stringify(value).replace(/[<>/\u2028\u2029]/g, (character) => UNSAFE_IN_CODE[character]);

const METER_SAMPLES = 20;
const METER_SAMPLE_MS = 150;

export const AUDIBLE_DECIBELS = -60;
export const SESSION_IDLE = "inApp('[part=\"session-toggle\"]').dataset.active === 'false'";
export const NOTES = "allInApp('.system-note').map((note) => note.textContent)";
export const hasDatabase = (databaseName) => `(async () => (await indexedDB.databases()).some(({ name }) => name === ${asCode(databaseName)}))()`;
export const withTables = (databaseName, useTables) => `(async () => {
  const name = ${asCode(databaseName)};
  if (!(await ${hasDatabase(databaseName)})) return [];
  const resultOf = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const database = await resultOf(indexedDB.open(name));
  const readAll = (tableName) => resultOf(database.transaction(tableName).objectStore(tableName).getAll());
  const putRow = (tableName, row) => resultOf(database.transaction(tableName, 'readwrite').objectStore(tableName).put(row));
  try {
    ${useTables}
  } finally {
    database.close();
  }
})()`;
export const savedRecordsOf = (prefix) =>
  withTables(
    `${prefix}-sessions`,
    `const eventsById = new Map((await readAll('logs')).map(({ id, events }) => [id, events]));
    return (await readAll('records')).reverse().map((record) => ({ ...record, events: eventsById.get(record.id) }));`,
  );
export const SAVED_USAGE = withTables('nunchi-voice-usage', "return await readAll('usage');");
export const SAVED_RECORDS = savedRecordsOf('nunchi-voice');
export const EVERYTHING_KEPT = `(async () => {
  const kept = JSON.stringify([{ ...localStorage }, await ${SAVED_RECORDS}, await ${SAVED_USAGE}]);
  return kept + inApp('[part="event-log"]').textContent + inApp('[part="conversation"]').textContent;
})()`;
export const stateIs = (state) => `inApp('[part="session-state"]').dataset.state === '${state}'`;
export const click = (part) => `inApp('[part="${part}"]').click()`;
export const count = (selector) => `allInApp(${JSON.stringify(selector)}).length`;
export const textOf = (selector) => `inApp(${JSON.stringify(selector)})?.textContent ?? ''`;
export const lastText = (selector) => `allInApp(${JSON.stringify(selector)}).at(-1)?.textContent ?? ''`;
export const metricText = (row) => `allInApp('[part="metrics"] dd')[${row}].textContent`;

const meterLevel = (part) => `Number(inApp('[part="${part}"] .level-meter').getAttribute('aria-valuenow'))`;

export function chooseModel(platformId, modelId) {
  return `(() => {
    const platform = inApp('select[id$="-platform"]');
    platform.value = ${JSON.stringify(platformId)};
    platform.dispatchEvent(new Event('change'));
    const model = inApp('select[id$="-model"]');
    model.value = ${JSON.stringify(modelId)};
    model.dispatchEvent(new Event('change'));
  })()`;
}

export function setField(suffix, value, eventName) {
  return `(() => {
    const field = inApp('[id$="-${suffix}"]');
    field.value = ${JSON.stringify(value)};
    field.dispatchEvent(new Event('${eventName}'));
  })()`;
}

export function sendTyped(text) {
  return `(() => {
    const composer = inApp('.composer');
    composer.querySelector('input').value = ${JSON.stringify(text)};
    composer.requestSubmit();
  })()`;
}

export async function startWithKey(page, key) {
  await page.evaluate(click('session-toggle'));
  await page.waitFor('inApp(\'[part="key-dialog"]\').open');
  await page.evaluate(`inApp('input[id$="-key-input"]').value = ${JSON.stringify(key)}`);
  await page.pressEnter();
}

export async function loudest(page, part) {
  let level = -Infinity;
  for (let i = 0; i < METER_SAMPLES; i++) {
    level = Math.max(level, await page.evaluate(meterLevel(part)));
    await sleep(METER_SAMPLE_MS);
  }
  return level;
}
