import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mountUsage } from '../src/components.js';
import { createTranslator } from '../src/i18n/index.js';
import { createUsageScreen } from '../src/playground/usage-screen.js';
import { openPlaygroundStorage } from '../src/storage/playground-storage.js';
import { roundTop } from '../src/ui/usage-chart.js';
import { createMemoryStorage, settle, until } from './helpers/fake-browser.js';
import { findByText, installFakeDom, texts } from './helpers/fake-dom.js';
import { createFakeIndexedDB } from './helpers/fake-indexed-db.js';
import { sessionRecord, usageRow } from './helpers/usage-rows.js';

const dom = installFakeDom();
const NOW = new Date(2026, 11, 31, 14, 30);
const ROWS = [
  usageRow({ startedAt: '2026-12-20T09:00:00', dollars: 5, model: 'gpt-live-1.2', usage: { seconds: 60 } }),
  usageRow({ startedAt: '2026-12-30T09:00:00', dollars: 0.5 }),
  usageRow({ startedAt: '2026-12-31T09:00:00', dollars: 0.25, sessionSeconds: 3700 }),
];

async function openScreen({ rows = ROWS, records = [], isPersistent = true, clock = { now: NOW }, ...options } = {}) {
  const container = dom.container();
  const kept = { rows, records, files: [], views: [], tell: null, isListening: true };
  const usageStore = {
    list: async () => kept.rows,
    isPersistent: async () => isPersistent,
    clear: async () => {
      kept.rows = [];
    },
    onChange: (listener) => {
      kept.tell = listener;
      return () => {
        kept.isListening = false;
      };
    },
  };
  const historyStore = {
    list: async () => kept.records,
    read: async (recordId) => kept.records.find(({ id }) => id === recordId) ?? null,
    idsWithEventText: async (text) => {
      await kept.searching?.(text);
      return kept.records.filter(({ events }) => JSON.stringify(events).includes(text)).map(({ id }) => id);
    },
    remove: async (recordId) => {
      kept.records = kept.records.filter(({ id }) => id !== recordId);
    },
    clear: async () => {
      kept.records = [];
    },
    onChange: () => () => {},
  };
  const screen = createUsageScreen(container, {
    translate: createTranslator('en'),
    usageStore,
    historyStore,
    saveFile: (file) => kept.files.push(file),
    onViewChange: (view) => kept.views.push(view),
    now: () => clock.now,
    ...options,
  });
  await settle();
  const press = (text) => findByText(container, 'button', text).dispatch('click');
  return {
    container,
    screen,
    kept,
    press,
    tiles: () => texts(container.querySelector('.usage-tiles'), 'dd'),
    buckets: () => container.querySelectorAll('.usage-bucket'),
    lines: () => container.querySelectorAll('.session-line'),
  };
}

test('the page opens on the last seven days, and another period changes the numbers, the columns and the table', async () => {
  const { container, press, tiles, buckets } = await openScreen();
  assert.deepEqual(tiles(), ['$0.7500', '1h 2m', '2,400', '$0.0120']);
  assert.equal(buckets().length, 7);
  const models = () => texts(container.querySelector('tbody'), '.usage-model');
  assert.deepEqual(models(), ['gemini-4-live']);
  press('Last 30 days');
  assert.equal(tiles()[0], '$5.7500');
  assert.equal(buckets().length, 30);
  assert.deepEqual(models(), ['gpt-live-1.2', 'gemini-4-live'], 'the most expensive first');
  press('Today');
  assert.equal(buckets().length, 24);
  assert.equal(container.querySelectorAll('button').find((button) => button.getAttribute('aria-pressed') === 'true').textContent, 'Today');
});

test('pointing at a date shows its three values and the cost of each model, and leaving goes back to the period', async () => {
  const { container, buckets } = await openScreen();
  const readout = () => container.querySelector('.usage-readout');
  const values = () => [readout().querySelector('h3').textContent, ...texts(readout(), '.usage-value'), ...texts(readout(), 'dd')];
  assert.deepEqual(values(), ['Last 7 days', '$0.7500'], 'the totals of the period are in the tiles only');
  buckets().at(-2).dispatch('pointerenter');
  assert.deepEqual(values(), ['Wednesday, December 30', '$0.5000', '$0.5000', '1,200', '1m 0s']);
  assert.ok(buckets().at(-2).classList.contains('pointed'));
  container.querySelector('.usage-buckets').dispatch('pointerleave');
  assert.equal(values()[0], 'Last 7 days');
  buckets().at(-3).dispatch('pointerenter');
  assert.deepEqual(values().slice(1), ['-', '-', '-', '-'], 'a date without use');
});

test('the arrow keys walk through the dates, and one tab stop is enough for all of them', async () => {
  const { container, buckets } = await openScreen();
  const focused = () => buckets().indexOf(container.getRootNode().activeElement);
  const tabStops = () => buckets().filter(({ tabIndex }) => tabIndex === 0).length;
  assert.equal(tabStops(), 1);
  buckets().at(-1).focus();
  buckets().at(-1).dispatch('focus');
  buckets().at(-1).dispatch('keydown', { key: 'ArrowLeft' });
  assert.equal(focused(), 5);
  buckets()[5].dispatch('focus');
  buckets()[5].dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(focused(), 6);
  buckets().at(-1).dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(focused(), 6, 'there is nothing after the last one');
  assert.equal(tabStops(), 1);
});

test('a conversation in another tab changes the page while a date is pointed at, and the focus stays', async () => {
  const { container, kept, buckets, tiles } = await openScreen();
  const day = buckets().at(-1);
  day.focus();
  day.dispatch('focus');
  kept.rows = [...ROWS, usageRow({ startedAt: '2026-12-31T14:00:00', dollars: 0.05 })];
  await kept.tell();
  assert.equal(tiles()[0], '$0.8000');
  assert.notEqual(buckets().at(-1), day);
  assert.equal(container.getRootNode().activeElement, buckets().at(-1));
  assert.equal(texts(container.querySelector('.usage-readout'), 'dd')[0], '$0.3000');
  assert.match(container.querySelector('.usage-latest').textContent, /gemini-4-live · 1m 0s · \$0\.0500/);
});

test('a date that was clicked stays when the pointer leaves, also after the ledger changes', async () => {
  const { container, kept, buckets } = await openScreen();
  const heading = () => container.querySelector('.usage-readout').querySelector('h3').textContent;
  buckets().at(-2).focus();
  buckets().at(-2).dispatch('focus');
  buckets().at(-1).dispatch('pointerenter');
  assert.equal(heading(), 'Thursday, December 31');
  container.querySelector('.usage-buckets').dispatch('pointerleave');
  assert.equal(heading(), 'Wednesday, December 30');
  await kept.tell();
  assert.equal(heading(), 'Wednesday, December 30');
  buckets().at(-2).dispatch('blur');
  assert.equal(heading(), 'Last 7 days');
});

test('a change of the ledger keeps the place of the keyboard and of the table', async () => {
  const { container, kept, press } = await openScreen();
  const focused = () => container.getRootNode().activeElement;
  press('Delete all usage');
  for (const control of ['save-csv', 'table', 'confirm-clear']) {
    const before = container.querySelectorAll('[data-control]').find(({ dataset }) => dataset.control === control);
    before.focus();
    await kept.tell();
    assert.equal(focused().dataset.control, control);
    assert.notEqual(focused(), before);
  }
  container.querySelector('.usage-table').scrollLeft = 120;
  await kept.tell();
  assert.equal(container.querySelector('.usage-table').scrollLeft, 120);
});

test('a page left open over night shows the new day when someone comes back to it', async () => {
  const clock = { now: NOW };
  const { container, press, tiles } = await openScreen({ clock });
  press('Today');
  assert.equal(tiles()[0], '$0.2500');
  clock.now = new Date(2027, 0, 1, 9);
  dom.dispatchDocument('visibilitychange');
  await settle();
  assert.equal(container.querySelector('.usage-empty').querySelector('h2').textContent, 'No usage in this period');
});

test('a measure nothing was counted in has no chart, and a bar is as high as its share of the axis', async () => {
  const { container, press } = await openScreen({ rows: ROWS.slice(0, 1) });
  press('Last 30 days');
  assert.deepEqual(texts(container, '.usage-plot-title'), ['Cost estimate', 'Conversation time']);
  assert.deepEqual(
    container.querySelectorAll('.usage-segment').map(({ style }) => style),
    ['height: 100%', 'height: 100%'],
  );
  assert.deepEqual([0.03, 0.2, 0.21, 7, 10, 1100].map(roundTop).map(String), ['0.05', '0.2', '0.25', '10', '10', '2000']);
});

test('the CSV holds the rows of the chosen period', async () => {
  const { kept, press } = await openScreen();
  press('Save as CSV');
  const [{ name, type, text }] = kept.files;
  assert.deepEqual([name, type, text.trim().split('\r\n').length], ['nunchi-voice-usage-2026-12-31.csv', 'text/csv', 3]);
});

test('deleting asks first, and then nothing is left', async () => {
  const { container, kept, press, tiles } = await openScreen();
  press('Delete all usage');
  press('Cancel');
  assert.equal(kept.rows.length, 3);
  press('Delete all usage');
  assert.equal(kept.rows.length, 3);
  press('Delete all usage');
  await settle();
  assert.equal(kept.rows.length, 0);
  assert.deepEqual(tiles(), ['$0.00', '0s', '0', '-']);
  assert.equal(container.querySelector('.usage-empty').querySelector('h2').textContent, 'No usage yet');
});

test('before anything is used the dashboard stands there with zeros, empty axes and a way to start', async () => {
  let starts = 0;
  const { container, press, tiles, buckets } = await openScreen({ rows: [], onStart: () => (starts += 1) });
  assert.deepEqual(tiles(), ['$0.00', '0s', '0', '-']);
  assert.deepEqual(texts(container, '.usage-plot-title'), ['Cost estimate', 'Tokens', 'Conversation time']);
  assert.deepEqual(texts(container, '.usage-tick').filter(Boolean), ['$0', '0', '0s']);
  assert.deepEqual([buckets().length, container.querySelectorAll('.usage-segment').length], [7, 0]);
  assert.deepEqual(texts(container.querySelector('.usage-table'), 'td'), ['No model used']);
  press('Go to Talk');
  assert.equal(starts, 1);
  press('Last 30 days');
  assert.equal(buckets().length, 30);
});

test('the saved sessions stay when the usage is deleted', async () => {
  const { kept, press, lines } = await openScreen({ records: [sessionRecord({ startedAt: '2026-12-31T09:00:00' })] });
  press('Delete all usage');
  press('Delete all usage');
  await settle();
  assert.deepEqual([kept.rows.length, kept.records.length, lines().length], [0, 1, 1]);
});

test('an empty period, an empty ledger and a browser that keeps nothing are explained', async () => {
  const older = await openScreen({ rows: ROWS.slice(0, 1) });
  assert.equal(older.container.querySelector('.usage-empty').querySelector('h2').textContent, 'No usage in this period');
  assert.equal(findByText(older.container, 'button', 'Save as CSV').disabled, true);
  older.press('Show all dates');
  assert.equal(older.container.querySelector('.usage-empty'), null);
  const blocked = await openScreen({ rows: [], isPersistent: false });
  assert.match(blocked.container.textContent, /only until you leave this page/);
  assert.equal(findByText(blocked.container, 'button', 'Delete all usage'), null);
});

test('a closed page stops listening and draws nothing more', async () => {
  const { container, screen, kept } = await openScreen();
  screen.close();
  kept.rows = [];
  await kept.tell();
  dom.dispatchDocument('visibilitychange');
  await settle();
  assert.equal(kept.isListening, false);
  assert.ok(container.querySelector('.usage-tiles'));
});

test('the mounted page takes the language and the theme chosen in the playground, and leaves nothing behind', async () => {
  const localStorage = createMemoryStorage();
  localStorage.setItem('shop.language', 'ko');
  localStorage.setItem('shop.theme', 'dark');
  const indexedDB = createFakeIndexedDB();
  const host = dom.shadowHost();
  const usage = mountUsage(host, { storagePrefix: 'shop', localStorage, indexedDB, theme: 'light' });
  await until(() => host.shadowRoot.querySelector('.usage-empty') !== null, { what: 'the page' });
  assert.equal(host.shadowRoot.querySelector('h1').textContent, createTranslator('ko')('usage.title'));
  assert.equal(usage.title, createTranslator('ko')('usage.title'));
  assert.equal(host.shadowRoot.querySelector('.vap').dataset.theme, 'dark');
  assert.deepEqual(indexedDB.names().sort(), ['shop-sessions', 'shop-usage']);
  usage.destroy();
  await until(() => indexedDB.connectionsTo('shop-usage') + indexedDB.connectionsTo('shop-sessions') === 0, { what: 'the closed database' });
  assert.equal(host.shadowRoot.children.length, 0);
});

const RECORDS = [
  sessionRecord({ startedAt: '2026-12-31T11:00:00', model: 'gpt-realtime-2.1', notes: ['HTTP 401: bad key'], eventNames: ['session.error'] }),
  sessionRecord({ startedAt: '2026-12-31T10:00:00', connectionMode: 'mock', cost: 0.9, eventNames: ['demo.start', 'demo.end'] }),
  sessionRecord({ startedAt: '2026-12-31T09:00:00', id: '2026-12-31T09:00:00', durationMs: 3_700_000, eventNames: ['setupComplete'] }),
];

test('the sessions of the ledger and of the history are one list, also the failed ones and the demo', async () => {
  const { lines, tiles } = await openScreen({ records: RECORDS });
  assert.equal(tiles()[0], '$0.7500', 'the demo is not in the sum');
  const shown = lines().map((line) => line.textContent);
  assert.equal(shown.length, 4);
  assert.match(shown[0], /11:00.*gpt-realtime-2\.1Error1m 0s · Events: 1HTTP 401: bad key$/);
  assert.match(shown[1], /10:00.*gemini-4-liveDemo1m 0s · Events: 2$/);
  assert.match(shown[2], /9:00.*gemini-4-live61m 40s · Events: 1 · \$0\.2500$/);
  assert.match(shown[3], /Dec 30.*1m 0s · no log · \$0\.5000$/);
});

test('the list follows the period, a date, a model and the errors, and each can be taken back', async () => {
  const { container, kept, press, buckets, lines } = await openScreen({ records: RECORDS });
  buckets().at(-2).dispatch('click');
  assert.equal(lines().length, 1);
  assert.deepEqual(kept.views.at(-1).zoom, [{ from: '2026-12-30', to: '2026-12-30' }]);
  press('Back');
  assert.equal(lines().length, 4);
  press('Errors only');
  assert.equal(lines().length, 1);
  assert.deepEqual(kept.views.at(-1), { period: 'week', zoom: [], model: null, onlyErrors: true, session: null });
  press('Errors only');
  container.querySelector('tbody').querySelector('.usage-model').dispatch('click');
  assert.equal(lines().length, 3);
  assert.equal(kept.views.at(-1).model, 'gemini-4-live');
  container
    .querySelectorAll('[data-control]')
    .find(({ dataset }) => dataset.control === 'drop-model')
    .dispatch('click');
  buckets().at(-1).dispatch('click');
  press('Today');
  assert.deepEqual([kept.views.at(-1).zoom, lines().length], [[], 3], 'another period has other dates');
  press('All');
  assert.equal(lines().length, 5);
});

test('a session opens in place with its events, and what is added while it runs follows', async () => {
  const opened = [];
  let isTalking = true;
  const { container, kept, lines } = await openScreen({
    records: RECORDS,
    canOpenRecord: () => !isTalking,
    onOpenRecord: (sessionId) => opened.push(sessionId),
  });
  lines()[2].dispatch('click');
  await settle();
  const logTypes = () => texts(container, '.log-type');
  assert.deepEqual(logTypes(), ['setupComplete']);
  assert.equal(kept.views.at(-1).session, RECORDS[2].id);
  const openButton = findByText(container, 'button', 'Open in Talk');
  assert.deepEqual([openButton.disabled, openButton.title], [true, 'Stop the running session to open a saved one.']);
  isTalking = false;
  await kept.tell();
  assert.deepEqual([openButton.disabled, openButton.title], [false, '']);
  openButton.dispatch('click');
  assert.deepEqual(opened, [RECORDS[2].id]);
  assert.equal(findByText(container, 'button', 'Clear'), null, 'a saved log is deleted with its record only');
  const [detail, line] = [container.querySelector('.session-detail'), lines()[2]];
  const grown = async (eventNames, droppedEvents) => {
    const longer = sessionRecord({ ...RECORDS[2], eventNames });
    kept.records = [...RECORDS.slice(0, 2), { ...longer, events: longer.events.slice(droppedEvents), droppedEvents }];
    await kept.tell();
    return logTypes();
  };
  assert.deepEqual(await grown(['setupComplete', 'serverContent'], 0), ['setupComplete', 'serverContent']);
  const longest = ['setupComplete', 'serverContent', 'usageMetadata'];
  assert.deepEqual(await grown(longest, 1), longest, 'nothing twice, also when the oldest were dropped');
  assert.deepEqual(await grown(longest, 1), longest);
  assert.equal(container.querySelector('.session-detail'), detail);
  assert.equal(lines()[2], line, 'the line stays, so the keyboard and the scrolled log keep their place');
  lines()[0].dispatch('click');
  await settle();
  assert.deepEqual(logTypes(), ['session.error']);
  assert.equal(container.querySelectorAll('.session-detail').length, 1);
  lines()[0].dispatch('click');
  assert.equal(container.querySelector('.session-detail'), null);
});

test('deleting a record leaves its cost, and deleting all of them asks first and leaves the usage', async () => {
  const { container, kept, press, lines, tiles } = await openScreen({ records: RECORDS });
  lines()[2].dispatch('click');
  await settle();
  press('Delete this record');
  await settle();
  assert.equal(kept.records.length, 2);
  assert.match(container.querySelector('.session-detail').textContent, /^There is no log of this session/);
  press('Delete all records and logs');
  assert.equal(kept.records.length, 2);
  press('Delete all records and logs');
  await settle();
  assert.deepEqual([kept.records.length, lines().length, tiles()[0]], [0, 2, '$0.7500']);
});

test('the search looks into the events, and typing keeps its field', async () => {
  const { container, lines } = await openScreen({ records: RECORDS });
  const field = container.querySelectorAll('input').find(({ type }) => type === 'search');
  const type = (value) => field.dispatch('input', { target: { value } });
  type('demo.end');
  assert.equal(container.querySelector('.sessions-status').textContent, 'Searching...');
  await until(() => lines().length === 1, { what: 'the search' });
  assert.equal(container.querySelector('.sessions-status').textContent, 'Sessions: 1');
  assert.equal(
    container.querySelectorAll('input').find(({ type: kind }) => kind === 'search'),
    field,
  );
  type(' ');
  assert.equal(lines().length, 4);
});

test('the answer to an earlier search is dropped when it comes late', async () => {
  const { container, kept, lines } = await openScreen({ records: RECORDS });
  const answers = {};
  kept.searching = (text) => new Promise((resolve) => (answers[text] = resolve));
  const field = container.querySelectorAll('input').find(({ type }) => type === 'search');
  for (const text of ['demo.end', 'session.error']) {
    field.dispatch('input', { target: { value: text } });
    await until(() => text in answers, { what: `the search for ${text}` });
  }
  answers['session.error']();
  await settle();
  answers['demo.end']();
  await settle();
  assert.equal(lines().length, 1);
  assert.match(lines()[0].textContent, /HTTP 401/);
});

test('a view with a session opens it wherever it is, and says so when it is not there', async () => {
  const older = Array.from({ length: 45 }, (unused, index) =>
    usageRow({ startedAt: `2026-11-${String(1 + (index % 28)).padStart(2, '0')}T0${index % 10}:00:00` }),
  );
  const target = older[0].sessionId;
  const { container, lines } = await openScreen({ rows: [...older, ...ROWS], view: { session: target, onlyErrors: true, period: 'nonsense' } });
  const opened = lines().find((line) => line.getAttribute('aria-expanded') === 'true');
  assert.match(opened.textContent, /Nov 1/);
  assert.match(container.querySelector('.session-detail').textContent, /only what it cost/);
  const gone = await openScreen({ view: { session: 'unknown' } });
  assert.equal(gone.kept.views.at(-1).session, null, 'the next visit does not look for it again');
  assert.ok(texts(gone.container, 'p').includes('That session is not in this browser.'));
  assert.equal(gone.container.querySelectorAll('p').find(({ textContent }) => textContent.startsWith('That session')).hidden, false);
});

test('twenty sessions are listed at a time', async () => {
  const rows = Array.from({ length: 24 }, (unused, hour) => usageRow({ startedAt: `2026-12-30T${String(hour).padStart(2, '0')}:00:00` }));
  const { container, press, lines } = await openScreen({ rows });
  assert.equal(lines().length, 20);
  press('Show more');
  assert.equal(lines().length, 24);
  assert.equal(findByText(container, 'button', 'Show more').hidden, true);
});

test('with records only, the page lists them and says that nothing was used', async () => {
  const { container, lines } = await openScreen({ rows: [], records: RECORDS });
  assert.equal(lines().length, 3);
  assert.equal(container.querySelector('.usage-empty').querySelector('h2').textContent, 'No usage yet');
});

test('a filter that hides the open session closes it, so the screen opens the same way again', async () => {
  const { container, kept, buckets, lines } = await openScreen({ records: RECORDS });
  lines()[3].dispatch('click');
  await settle();
  buckets().at(-1).dispatch('click');
  assert.equal(container.querySelector('.session-detail'), null);
  const { zoom, session } = kept.views.at(-1);
  assert.deepEqual([zoom, session], [[{ from: '2026-12-31', to: '2026-12-31' }], null]);
});

test('deleting a session that cost nothing takes it out of the view too', async () => {
  const { container, kept, press, lines } = await openScreen({ records: RECORDS });
  lines()[1].dispatch('click');
  await settle();
  press('Delete this record');
  await settle();
  assert.equal(lines().length, 3);
  assert.equal(container.querySelector('.session-detail'), null);
  assert.equal(kept.views.at(-1).session, null);
});

test('taking back the date brings back the numbers of the period', async () => {
  const { container, press, buckets } = await openScreen({ records: RECORDS });
  const heading = () => container.querySelector('.usage-readout').querySelector('h3').textContent;
  buckets().at(-1).dispatch('click');
  container.querySelector('.usage-buckets').dispatch('pointerleave');
  assert.equal(heading(), 'Thursday, December 31');
  press('Back');
  assert.equal(heading(), 'Last 7 days');
});

test('dragging over dates zooms into them, a click goes on into the hours, and back and reset return', async () => {
  const { container, kept, press, tiles, buckets } = await openScreen({ records: RECORDS });
  const shown = () => [buckets().length, tiles()[0], container.querySelector('.usage-filters')?.querySelector('strong').textContent.replace(/\s/g, ' ')];
  const drag = (from, to) => {
    buckets().at(from).dispatch('pointerdown');
    buckets().at(to).dispatch('pointerenter');
    const picked = buckets().filter(({ classList }) => classList.contains('picked')).length;
    container.querySelector('.usage-buckets').dispatch('pointerup');
    return picked;
  };
  press('Last 30 days');
  assert.deepEqual(shown(), [30, '$5.7500', undefined]);
  assert.equal(drag(-1, -3), 3, 'the dates under the drag are marked, in either direction');
  assert.deepEqual(shown(), [3, '$0.7500', 'Dec 29 to Dec 31']);
  assert.equal(container.querySelector('.usage-readout').querySelector('h3').textContent, 'Dec 29 to Dec 31');
  buckets().at(-2).dispatch('pointerdown');
  container.querySelector('.usage-buckets').dispatch('pointerup');
  buckets().at(-2).dispatch('click');
  assert.deepEqual(shown(), [24, '$0.5000', 'Wednesday, December 30']);
  drag(8, 10);
  assert.deepEqual(shown(), [3, '$0.5000', 'Dec 30, 8 AM to Dec 30, 10 AM']);
  drag(0, 2);
  assert.equal(kept.views.at(-1).zoom.length, 3, 'what is shown already is not a new step');
  press('Back');
  assert.equal(shown()[0], 24);
  press('Back');
  assert.equal(shown()[0], 3);
  buckets().at(0).dispatch('click');
  press('Reset');
  assert.deepEqual(shown(), [30, '$5.7500', undefined]);
  assert.deepEqual(kept.views.at(-1).zoom, []);
});

test('a drag that leaves the chart is dropped, and the keyboard takes a range with shift and the arrows', async () => {
  const { container, buckets } = await openScreen();
  const picked = () => buckets().filter(({ classList }) => classList.contains('picked')).length;
  buckets()[1].dispatch('pointerdown');
  buckets()[4].dispatch('pointerenter');
  assert.equal(picked(), 4);
  container.querySelector('.usage-buckets').dispatch('pointerleave');
  container.querySelector('.usage-buckets').dispatch('pointerup');
  assert.deepEqual([picked(), buckets().length], [0, 7]);
  buckets().at(-1).focus();
  buckets().at(-1).dispatch('keydown', { key: 'ArrowLeft', shiftKey: true });
  buckets().at(-2).dispatch('keydown', { key: 'ArrowLeft', shiftKey: true });
  assert.equal(picked(), 3);
  buckets().at(-3).dispatch('keydown', { key: 'Escape' });
  assert.equal(picked(), 0);
  buckets().at(-1).dispatch('keydown', { key: 'ArrowLeft', shiftKey: true });
  buckets().at(-2).dispatch('click');
  assert.equal(buckets().length, 2);
  const focused = () => container.getRootNode().activeElement;
  assert.equal(focused(), buckets()[0], 'the date that had the keyboard keeps it');
  focused().dispatch('click');
  assert.deepEqual([buckets().length, buckets().indexOf(focused())], [24, 23], 'and when it is gone, the chart keeps the keyboard');
});

test('choosing a model shows only its numbers, bars and sessions, and the others stay to choose from', async () => {
  const { container, kept, press, tiles, lines } = await openScreen({ records: RECORDS });
  const legend = () => container.querySelector('.usage-legend').querySelectorAll('button');
  const dimmed = () => container.querySelectorAll('.dimmed').length;
  press('Last 30 days');
  assert.deepEqual([tiles()[0], container.querySelectorAll('.usage-segment').length, dimmed()], ['$5.7500', 8, 0]);
  legend()
    .find(({ textContent }) => textContent === 'gpt-live-1.2')
    .dispatch('click');
  assert.deepEqual([tiles()[0], container.querySelectorAll('.usage-segment').length], ['$5.0000', 2]);
  assert.deepEqual([legend().length, container.querySelector('tbody').querySelectorAll('tr').length, dimmed()], [2, 2, 2]);
  assert.equal(kept.views.at(-1).model, 'gpt-live-1.2');
  press('Save as CSV');
  assert.equal(kept.files[0].text.trim().split('\r\n').length, 2);
  press('Last 7 days');
  assert.equal(container.querySelector('.usage-empty').querySelector('h2').textContent, 'No usage in this period');
  container.querySelector('.usage-empty').querySelector('button').dispatch('click');
  assert.deepEqual([tiles()[0], dimmed(), lines().length], ['$0.7500', 0, 4]);
});

test('a saved zoom opens again, and a broken one is left out', async () => {
  const zoom = [{ from: 'x', to: 'y' }, 'no', { from: '2026-12-31', to: '2026-12-30' }, { from: '2026-12-30', to: '2026-12-30' }];
  const { press, buckets } = await openScreen({ view: { zoom } });
  assert.equal(buckets().length, 24);
  press('Back');
  assert.equal(buckets().length, 7);
});

test('a host keeps the view of the mounted page and opens a session in its own playground', async () => {
  const [record] = RECORDS;
  const storage = { localStorage: createMemoryStorage(), indexedDB: createFakeIndexedDB() };
  await openPlaygroundStorage({ prefix: 'shop', hostStorage: storage }).history.add(record);
  const [views, opened] = [[], []];
  const host = dom.shadowHost();
  const usage = mountUsage(host, {
    storagePrefix: 'shop',
    ...storage,
    view: { session: record.id },
    onViewChange: (view) => views.push(view),
    onOpenRecord: (sessionId) => opened.push(sessionId),
  });
  const openButton = () => findByText(host.shadowRoot, 'button', 'Open in Talk');
  await until(openButton, { what: 'the session of the given view' });
  openButton().dispatch('click');
  assert.deepEqual(opened, [record.id]);
  findByText(host.shadowRoot, 'button', 'Today').dispatch('click');
  assert.equal(views.at(-1).period, 'today');
  usage.destroy();
});
