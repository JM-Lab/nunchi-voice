import { openPage } from './chrome.js';
import { SAVED_RECORDS, SAVED_USAGE, asCode, count, textOf } from './playground-page.js';
import { sampleUsage, savedSession, writeUsage } from './sample-usage.js';

const DAY_MS = 86_400_000;
const VIEWPORTS = [
  { name: 'usage on a desktop', viewport: { width: 1440, height: 900 }, language: 'en' },
  { name: 'usage on a dark laptop', viewport: { width: 1024, height: 768, colorScheme: 'dark' }, language: 'ko' },
  { name: 'usage on a phone', viewport: { width: 390, height: 800, mobile: true, scale: 2 }, language: 'ko' },
  { name: 'usage on a small phone', viewport: { width: 360, height: 740, mobile: true, scale: 2 }, language: 'en' },
];
const LOG_LENGTH = 400;
const LONG_REASON = 'HTTP 429: a long reason that has to wrap on a phone instead of making the list wider than the screen';
const FITS_WIDTH = 'document.documentElement.scrollWidth <= window.innerWidth && inApp(".usage").scrollWidth <= inApp(".usage").clientWidth';
const UNNAMED_BUTTONS = "allInApp('button').filter((button) => !button.textContent.trim() && !button.getAttribute('aria-label')).length";
const LABELS_OVERLAP = `(() => {
  const boxes = allInApp('.usage-bucket-date').filter((date) => date.textContent).map((date) => date.getBoundingClientRect());
  return boxes.some((box, index) => index > 0 && box.left < boxes[index - 1].right);
})()`;
const LONGEST_OPENING_MS = 1000;
const MOST_EARLY_LEAVES = 10;
const OPENED_AT = 'window.openedAt';
const LEFT_WHILE_OPENING = "sessionStorage.getItem('left-while-opening') === 'true'";
const LEAVE_WHILE_OPENING = `(() => {
  ${OPENED_AT} = {};
  const isNextPage = location.search.includes('next=1');
  const open = IDBFactory.prototype.open;
  IDBFactory.prototype.open = function (name, version) {
    const request = open.call(this, name, version);
    request.addEventListener('success', () => { ${OPENED_AT}[name.split('-').at(-1)] = performance.now(); });
    const leave = () => setTimeout(() => { location.href = '?next=1&lang=en'; });
    if (!isNextPage && document.readyState === 'complete') leave();
    else if (!isNextPage) window.addEventListener('load', leave);
    return request;
  };
  window.addEventListener('pagehide', ({ persisted }) => {
    if (!isNextPage) sessionStorage.setItem('left-while-opening', persisted && !${OPENED_AT}.sessions);
  });
})()`;

async function checkSessions({ page, expect, press, address, row }) {
  const sessionCount = count('.session');
  await page.evaluate(
    `localStorage.setItem('nunchi-voice.history', ${asCode(JSON.stringify([savedSession(row, { eventCount: LOG_LENGTH, notes: [LONG_REASON] })]))})`,
  );
  await page.goto(address);
  await page.evaluate(`inApp('[part="history-toggle"]').click()`);
  await page.waitFor("Boolean(inApp('.record-open'))");
  await page.evaluate("inApp('.record-open').click()");
  await page.waitFor(`${textOf('.bubble.user .text')} === 'Is it open late?'`).catch(() => expect(false, 'the history does not open the session'));
  await page.evaluate(`inApp('[part="metrics"] .text-link').click()`);
  await page.waitFor(`${count('.session-detail .log-row')} === ${LOG_LENGTH}`).catch(() => expect(false, 'the cost of a session does not lead to its log'));
  expect(await page.evaluate(FITS_WIDTH), 'an open session is wider than the screen');
  const place = await page.evaluate(
    "(() => { const box = inApp('.session-line[aria-expanded=true]').getBoundingClientRect(); return { top: box.top, height: window.innerHeight }; })()",
  );
  expect(place.top >= 0 && place.top < place.height, 'the cost of a session does not scroll to its line');

  await page.evaluate("inApp('.sessions-toolbar button').click()");
  expect((await page.evaluate(sessionCount)) === 1, 'the errors filter lists sessions without an error');
  await page.evaluate("inApp('.sessions-toolbar button').click()");
  await page.evaluate(
    "(() => { const field = inApp('.sessions-toolbar input'); field.focus(); field.value = 'EVENT.399'; field.dispatchEvent(new Event('input')); })()",
  );
  await page.waitFor(`${sessionCount} === 1`).catch(() => expect(false, 'the search does not find the event'));
  expect(await page.evaluate("inApp('.sessions-toolbar input') === appRoot().activeElement"), 'the search field lost the keyboard');

  await openUsage(page, address);
  await press('all');
  await page.evaluate("inApp('.sessions-toolbar button').click()");
  await page.evaluate("inApp('.session-line').click()");
  await page.waitFor("Boolean(inApp('.session-actions button'))");
  await page.evaluate("inApp('.session-actions button').click()");
  await page.waitFor(`${textOf('.bubble.user .text')} === 'Is it open late?'`).catch(() => expect(false, 'the session does not open in Talk'));

  await openUsage(page, address);
  await page.waitFor(`${sessionCount} > 1`);
  await press('clear-records');
  expect(await page.evaluate(FITS_WIDTH), 'the question before deleting the records is wider than the screen');
  await press('confirm-clear-records');
  await page.waitFor(`!inApp('[data-control="clear-records"]')`).catch(() => expect(false, 'the records are still there'));
  expect((await page.evaluate(SAVED_RECORDS)).length === 0, 'deleting left records in the browser');
  expect((await page.evaluate(SAVED_USAGE)).length > 0, 'deleting the records also deleted the usage');
}

const BUCKET_MIDDLES = `(() => {
  inApp('.usage-chart').scrollIntoView({ block: 'center' });
  return allInApp('.usage-bucket').map((bucket) => bucket.getBoundingClientRect()).map((box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 }));
})()`;

async function checkZoom({ page, expect, press, drag }) {
  const columns = count('.usage-bucket');
  await press('month');
  const middles = await page.evaluate(BUCKET_MIDDLES);
  await drag(middles[10], middles[16]);
  await page.waitFor(`${columns} === 7`).catch(() => expect(false, 'dragging over seven dates does not zoom into them'));
  expect(await page.evaluate(FITS_WIDTH), 'the zoomed chart with its filters is wider than the screen');
  expect(!(await page.evaluate(LABELS_OVERLAP)), 'the dates of a zoomed chart overlap');
  const [day] = await page.evaluate(BUCKET_MIDDLES);
  await drag(day, day);
  await page.waitFor(`${columns} === 24`).catch(() => expect(false, 'a press on one date does not open its hours'));
  await press('back');
  await page.waitFor(`${columns} === 7`).catch(() => expect(false, 'back does not return to the range before'));
  await page.evaluate("inApp('.usage-legend button').click()");
  await page.waitFor(`${count('.usage-table .dimmed')} > 0`).catch(() => expect(false, 'choosing a model does not set the others back'));
  expect(await page.evaluate(FITS_WIDTH), 'the filters are wider than the screen');
  await press('reset');
  await page.waitFor(`${columns} === 30 && !inApp('.usage-filters')`).catch(() => expect(false, 'reset does not bring back the period'));
  await press('all');
}

async function openUsage(page, address) {
  await page.goto(address);
  await page.evaluate(`inApp('[data-screen="usage"]').click()`);
  await page.waitFor("Boolean(inApp('.usage-head'))");
}

async function checkUsagePage({ name, viewport, language }, baseUrl) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`${name}: ${message}`);
  };
  const page = await openPage(viewport);
  const press = (control) => page.evaluate(`inApp('[data-control="${control}"]').click()`);
  try {
    const address = `${baseUrl}?lang=${language}`;
    await page.goto(address);
    await page.evaluate(SAVED_RECORDS);
    await openUsage(page, address);
    expect((await page.evaluate(count('.usage-empty button'))) === 1, 'an empty ledger does not lead to a conversation');
    expect(await page.evaluate(FITS_WIDTH), 'the empty screen is wider than the page');

    const rows = sampleUsage({ now: Date.now(), days: 120 });
    await page.evaluate(writeUsage(rows));
    await page.waitFor(`${count('.usage-bucket')} === 7`).catch(() => expect(false, 'what another document wrote did not show up'));
    for (const [period, isCountRight] of [
      ['today', (shown) => shown === 24],
      ['week', (shown) => shown === 7],
      ['month', (shown) => shown === 30],
      ['all', (shown) => shown >= 4 && shown <= 5],
    ]) {
      await press(period);
      const shown = await page.evaluate(count('.usage-bucket'));
      expect(isCountRight(shown), `${period} has ${shown} columns`);
      expect(await page.evaluate(FITS_WIDTH), `${period} is wider than the screen`);
      expect(!(await page.evaluate(LABELS_OVERLAP)), `the dates of ${period} overlap`);
    }
    expect((await page.evaluate(UNNAMED_BUTTONS)) === 0, 'there are buttons without a name');
    expect((await page.evaluate("getComputedStyle(inApp('.usage-segment')).backgroundColor")) !== 'rgba(0, 0, 0, 0)', 'the bars have no color');

    const wholePeriod = await page.evaluate(textOf('.usage-readout'));
    const column = await page.evaluate(`(() => {
      inApp('.usage-chart').scrollIntoView({ block: 'center' });
      const box = allInApp('.usage-bucket').at(-1).getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    })()`);
    await (viewport.mobile ? page.tap(column) : page.moveMouse(column));
    await page.waitFor(`${textOf('.usage-readout')} !== ${JSON.stringify(wholePeriod)}`).catch(() => expect(false, 'pointing at a date shows nothing'));
    await checkZoom({ page, expect, press, drag: viewport.mobile ? page.swipe : page.dragMouseAcross });

    await page.evaluate(`(() => {
      const createObjectURL = URL.createObjectURL;
      URL.createObjectURL = (blob) => { window.savedCsv = blob.text(); return createObjectURL(blob); };
    })()`);
    await page.evaluate("inApp('.usage-actions button').click()");
    const csv = await page.evaluate('window.savedCsv');
    expect(csv.trim().split('\r\n').length === rows.length + 1, 'the CSV does not hold one line for each row');

    await checkSessions({
      page,
      expect,
      press,
      address,
      row: rows.find(({ part, startedAt }) => part === 'voice' && startedAt < new Date(Date.now() - 40 * DAY_MS).toISOString()),
    });

    await press('clear');
    expect(await page.evaluate(FITS_WIDTH), 'the question before deleting is wider than the screen');
    expect((await page.evaluate(SAVED_USAGE)).length === rows.length, 'the first press deleted the usage without asking');
    await page.evaluate("inApp('.usage-actions .danger').click()");
    await page.waitFor(`${count('.usage-empty')} === 1`).catch(() => expect(false, 'the page still shows deleted usage'));
    expect((await page.evaluate(SAVED_USAGE)).length === 0, 'deleting left usage in the browser');
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
  } finally {
    await page.close();
  }
  return failures;
}

async function leaveEarly(baseUrl) {
  const page = await openPage({ ...VIEWPORTS[0].viewport, initScript: LEAVE_WHILE_OPENING });
  try {
    await page.evaluate(`location.href = ${JSON.stringify(`${baseUrl}?lang=en`)}`);
    await page.waitFor(`location.search.includes('next=1') && ${OPENED_AT}?.sessions > 0`);
    if (!(await page.evaluate(LEFT_WHILE_OPENING))) return { isStaged: false };
    return { isStaged: true, waitedMs: await page.evaluate(`${OPENED_AT}.sessions - performance.getEntriesByType('navigation')[0].domInteractive`) };
  } finally {
    await page.close();
  }
}

async function checkEarlyLeave(baseUrl) {
  try {
    for (let i = 0; i < MOST_EARLY_LEAVES; i += 1) {
      const { isStaged, waitedMs } = await leaveEarly(baseUrl);
      if (isStaged) return waitedMs < LONGEST_OPENING_MS ? [] : ['leaving at once: the page left behind keeps the next one from its sessions'];
    }
    return [`leaving at once: in ${MOST_EARLY_LEAVES} tries the page was never left while it opened its sessions`];
  } catch (error) {
    return [`leaving at once: ${error.message}`];
  }
}

export const USAGE_SCENARIO_COUNT = VIEWPORTS.length + 1;

export async function runUsageScenarios(baseUrl) {
  return (await Promise.all([checkEarlyLeave(baseUrl), ...VIEWPORTS.map((scenario) => checkUsagePage(scenario, baseUrl))])).flat();
}
