import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { MODEL_PRICES } from '../src/data/engines.js';
import { createCostMeter, createPriceTable, priceUsage } from '../src/lib/cost.js';
import { createMetrics } from '../src/lib/metrics.js';
import { renderMetricsPanel } from '../src/ui/metrics-panel.js';
import { installFakeDom, texts } from './helpers/fake-dom.js';

const dom = installFakeDom();
const translate = createTranslator('en');

function valueFor(container, label) {
  const labels = texts(container, 'dt');
  return texts(container, 'dd')[labels.indexOf(label)];
}

function costPanel({ usage = [], priceTables, language = 'en', ...rest }) {
  let tables = priceTables ?? [createPriceTable({ prices: MODEL_PRICES, pricesDate: '2026-12-31' })];
  const meter = createCostMeter({ currentPrices: () => tables[0] });
  for (const event of usage) {
    meter.record({ at: 0, ...event });
    if (tables.length > 1) tables = tables.slice(1);
  }
  const { dollars, parts } = meter.report();
  const container = dom.container('div');
  renderMetricsPanel(container, {
    summary: createMetrics().summary(),
    cost: dollars,
    costParts: parts,
    priceTable: tables[0],
    translate: createTranslator(language),
    ...rest,
  });
  const cells = texts(container, '.cost-part');
  return {
    total: valueFor(container, language === 'ko' ? '\uc608\uc0c1 \ube44\uc6a9' : 'Cost estimate'),
    lines: cells.flatMap((name, index) => (index % 2 ? [] : [[name, cells[index + 1]]])),
    notes: texts(container, 'p').map((note) => note.trim()),
  };
}

test('an idle session shows dashes and zero counts', () => {
  const container = dom.container('div');
  renderMetricsPanel(container, { summary: createMetrics().summary(), cost: null, priceTable: { pricesDate: '2026-11-24', pricesId: 'abc' }, translate });
  assert.equal(valueFor(container, 'Connection time'), '-');
  assert.equal(valueFor(container, 'Replies'), '0');
  assert.equal(valueFor(container, 'Cost estimate'), '-');
  assert.deepEqual(texts(container, 'p'), ['Price table 2026-11-24 (abc).']);
});

test('recorded events turn into seconds, percent and dollars', () => {
  const metrics = createMetrics();
  [
    { type: 'state', state: 'ready', at: 430 },
    { type: 'vad.start', at: 1000 },
    { type: 'user.partial', at: 1780 },
    { type: 'vad.stop', at: 2000 },
    { type: 'audio.out.start', turnId: 'r1', at: 2640 },
    { type: 'interrupted', turnId: 'r1', at: 3000 },
    { type: 'usage', usage: { contextRatio: 0.16 }, at: 3100 },
  ].forEach((event) => metrics.record(event));
  const container = dom.container('div');
  renderMetricsPanel(container, { summary: metrics.summary(), cost: 0.0123456, translate });
  assert.equal(valueFor(container, 'Connection time'), '0.43s');
  assert.equal(valueFor(container, 'Last reply delay'), '0.64s');
  assert.equal(valueFor(container, 'Time to first transcript'), '0.78s');
  assert.equal(valueFor(container, 'Interruptions'), '1');
  assert.equal(valueFor(container, 'Context used'), '16%');
  assert.equal(valueFor(container, 'Cost estimate'), '$0.0123');
  assert.equal(valueFor(container, 'Session time'), '3.1s');
});

test('one model shows only the total, and which prices it was counted with', () => {
  const { pricesId } = createPriceTable({ prices: MODEL_PRICES });
  const panel = costPanel({ usage: [{ model: 'gpt-live-1.2', usage: { seconds: 60 } }] });
  assert.equal(panel.total, '$0.0500');
  assert.deepEqual(panel.lines, []);
  assert.deepEqual(panel.notes, [`Price table 2026-12-31 (${pricesId}).`]);
});

test('a second model adds a line for each under the total, the voice first', () => {
  const panel = costPanel({
    usage: [
      { part: 'transcription', model: 'gpt-transcribe', usage: { seconds: 60 } },
      { model: 'gpt-realtime-2.1', usage: { inputAudioTokens: 1000 } },
      { part: 'delegate', model: 'someone-elses-model', usage: { inputTextTokens: 10 } },
    ],
  });
  assert.equal(panel.total, '$0.0365 or more');
  assert.deepEqual(panel.lines, [
    ['Voice gpt-realtime-2.1', '$0.0320'],
    ['Transcription gpt-transcribe', '$0.0045'],
    ['Delegation someone-elses-model', '-'],
  ]);
  assert.equal(panel.notes[0], 'Left out because its price is not known: Delegation someone-elses-model.');
});

test('tokens without a rate are named and counted, and the total says it is not all', () => {
  const usage = { inputTextTokens: 943, inputOtherTokens: 1473, outputTextTokens: 44, outputOtherTokens: 59 };
  const twice = [
    { model: 'gemini-4-live', usage },
    { model: 'gemini-4-live', usage },
  ];
  const english = costPanel({ usage: twice });
  assert.equal(english.total, '$0.0018 or more');
  assert.equal(english.notes[0], 'Left out because its price is not known: 2,946 input tokens of an unknown kind, 118 output tokens of an unknown kind.');
  assert.match(costPanel({ usage: twice, language: 'ko' }).total, /^\$0\.0018 \uc774\uc0c1$/);
});

test('a model without a price is named instead of being guessed', () => {
  const panel = costPanel({ usage: [{ model: 'my-model', usage: { inputTextTokens: 5 } }] });
  assert.equal(panel.total, '-');
  assert.equal(panel.notes[0], 'Not counted because its price is not known: Voice my-model.');
  assert.match(panel.notes[1], /^Price table /);
});

test('prices that changed on the way show what was counted with the earlier ones', () => {
  const first = createPriceTable({ prices: { talker: { activePerMinute: 0.05 } }, pricesDate: '2026-12-31' });
  const second = createPriceTable({ prices: { talker: { activePerMinute: 0.04 } } });
  const minute = { model: 'talker', usage: { seconds: 60 } };
  const panel = costPanel({ usage: [minute, minute], priceTables: [first, second] });
  assert.equal(panel.total, '$0.0900');
  assert.deepEqual(panel.lines, [
    [`Voice talkerearlier prices 2026-12-31 (${first.pricesId})`, '$0.0500'],
    ['Voice talker', '$0.0400'],
  ]);
  assert.deepEqual(panel.notes, [`Price table ${second.pricesId}.`], 'prices without a date show their id alone');
});

test('a record from before the cost lines shows its total and no price table it cannot know', () => {
  const panel = costPanel({ cost: 0.0039, costParts: undefined, priceTable: null });
  assert.equal(panel.total, '$0.0039');
  assert.deepEqual(panel.notes, []);
});

test('everything that can be left out of a cost has words for it', () => {
  const amounts = ['Audio', 'Text', 'Other'].flatMap((kind) => [`input${kind}Tokens`, `output${kind}Tokens`]);
  const usage = Object.fromEntries(
    [...amounts, 'cachedAudioTokens', 'cachedTextTokens', 'cacheWriteTextTokens', 'seconds', 'pausedSeconds'].map((name) => [name, 10]),
  );
  const { missing } = priceUsage(usage, {});
  assert.equal(missing.length, 8);
  for (const rateName of missing) assert.ok(translate.has(`leftOut.${rateName}`), rateName);
});

test('tokens are shown for models billed by the token, and not for one billed by the minute', () => {
  const panelFor = (usage) => {
    const container = dom.container('div');
    renderMetricsPanel(container, { summary: createMetrics().summary(), cost: 0.01, costParts: [{ part: 'voice', usage, price: {}, missing: [] }], translate });
    return container;
  };
  const byToken = panelFor({ inputAudioTokens: 1234, inputTextTokens: 1000, outputAudioTokens: 56 });
  assert.deepEqual([valueFor(byToken, 'Input tokens'), valueFor(byToken, 'Output tokens')], ['2,234', '56']);
  assert.equal(texts(panelFor({ seconds: 30 }), 'dt').includes('Input tokens'), false);
});
