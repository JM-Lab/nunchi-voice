import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODEL_PRICES, PRICE_TABLE_DATE } from '../src/data/engines.js';
import { createCostMeter, createPriceBook, createPriceTable, priceUsage, readPrices, tokensUsed } from '../src/lib/cost.js';

const TIMED_PRICE = { activePerMinute: 0.05, standbyPerMinute: 0.02, minimumBilledSeconds: 15 };
const CHEAPER_PRICE = { ...TIMED_PRICE, activePerMinute: 0.04 };
const TOKEN_USAGE = {
  inputAudioTokens: 1_000_000,
  inputTextTokens: 1_000_000,
  cachedAudioTokens: 500_000,
  cachedTextTokens: 500_000,
  outputAudioTokens: 1_000_000,
  outputTextTokens: 1_000_000,
};

function assertDollars(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? 'dollars'}: ${actual}, not ${expected}`);
}

function meterWith(prices, pricesDate) {
  let table = createPriceTable({ prices, pricesDate });
  const meter = createCostMeter({ currentPrices: () => table });
  const setPrices = (nextPrices, nextDate) => {
    table = createPriceTable({ prices: nextPrices, pricesDate: nextDate });
  };
  const talkUntil = (seconds, pausedSeconds = 0) =>
    meter.record({ model: 'timed', usage: { seconds, pausedSeconds, contextRatio: 0.1 }, cumulative: true, at: seconds * 1000 });
  return { ...meter, setPrices, talkUntil };
}

test('tokens cost the rate of their kind, and the cached part of the input its lower rate', () => {
  const { dollars, missing } = priceUsage(TOKEN_USAGE, MODEL_PRICES['gpt-realtime-2.1-mini']);
  assertDollars(dollars, 0.5 * 10 + 0.5 * 0.3 + 0.5 * 0.6 + 0.5 * 0.06 + 20 + 2.4);
  assert.deepEqual(missing, []);
  const withoutCachedRates = { audioInputPerMillion: 10, textInputPerMillion: 1, audioOutputPerMillion: 20, textOutputPerMillion: 2 };
  assertDollars(priceUsage(TOKEN_USAGE, withoutCachedRates).dollars, 33, 'cached input at the full rate');
  assertDollars(priceUsage({ inputTextTokens: 100, cachedTextTokens: 900 }, { textInputPerMillion: 1 }).dollars, 0.0001, 'no more cached than there is');
});

test('input that was written to the cache costs its own rate, and is not counted as ordinary input too', () => {
  const usage = { inputTextTokens: 12_000, cachedTextTokens: 4000, cacheWriteTextTokens: 7000 };
  const price = { textInputPerMillion: 100, cachedTextInputPerMillion: 10, cacheWriteTextInputPerMillion: 125 };
  assertDollars(priceUsage(usage, price).dollars, (1000 * 100 + 4000 * 10 + 7000 * 125) / 1_000_000);
  assert.deepEqual(priceUsage(usage, { textInputPerMillion: 100 }).missing, ['cacheWriteTextInputPerMillion'], 'writing costs more, so it is not guessed');
});

test('tokens of an unnamed kind stay out of the cost until someone gives them a rate', () => {
  const usage = { inputTextTokens: 943, inputOtherTokens: 2946, outputAudioTokens: 52, outputTextTokens: 44, outputOtherTokens: 118 };
  const price = MODEL_PRICES['gemini-4-live'];
  const { dollars, missing } = priceUsage(usage, price);
  assertDollars(dollars, (943 * 0.75 + 52 * 12 + 44 * 4.5) / 1_000_000);
  assert.deepEqual(missing, ['otherInputPerMillion', 'otherOutputPerMillion']);
  const withRates = priceUsage(usage, { ...price, otherInputPerMillion: 0.75, otherOutputPerMillion: 4.5 });
  assertDollars(withRates.dollars - dollars, (2946 * 0.75 + 118 * 4.5) / 1_000_000);
  assert.deepEqual(withRates.missing, []);
});

test('time costs its minute rate, standby its own, and at least the minimum', () => {
  assertDollars(priceUsage({ seconds: 6 }, TIMED_PRICE).dollars, (15 * 0.05) / 60);
  assertDollars(priceUsage({ seconds: 90, pausedSeconds: 30 }, TIMED_PRICE).dollars, (60 * 0.05 + 30 * 0.02) / 60);
  assertDollars(priceUsage({ seconds: 90, pausedSeconds: 30 }, { activePerMinute: 0.05 }).dollars, (90 * 0.05) / 60, 'no standby rate, every second is active');
});

test('a model that bills minutes and tokens together needs nothing but its rates', () => {
  const price = { activePerMinute: 0.08, textInputPerMillion: 0.2, textOutputPerMillion: 6 };
  assertDollars(priceUsage({ seconds: 60, inputTextTokens: 1_000_000, outputTextTokens: 1_000_000 }, price).dollars, 6.28);
});

test('an amount without a rate is named, not counted as free', () => {
  const audioOnly = { audioInputPerMillion: 10, audioOutputPerMillion: 20 };
  assert.deepEqual(priceUsage(TOKEN_USAGE, audioOnly), { dollars: 30, missing: ['textInputPerMillion', 'textOutputPerMillion'] });
  assert.deepEqual(priceUsage({ ...TOKEN_USAGE, inputTextTokens: 0, cachedTextTokens: 0, outputTextTokens: 0 }, audioOnly), { dollars: 30, missing: [] });
  assert.deepEqual(priceUsage({ inputTextTokens: 10 }, { textInputPerMillion: 0 }), { dollars: 0, missing: [] }, 'a rate of zero is a price');
  assert.deepEqual(priceUsage({ inputAudioTokens: 0, inputTextTokens: 10 }, audioOnly), { dollars: null, missing: ['textInputPerMillion'] });
});

test('without a price, or with one that is not a number, there is no cost', () => {
  for (const price of [null, undefined, {}, { activePerMinute: 'free' }])
    assert.deepEqual(priceUsage({ seconds: 20 }, price), { dollars: null, missing: ['activePerMinute'] });
  for (const usage of [{}, null, { seconds: null, contextRatio: 0.2 }]) assert.deepEqual(priceUsage(usage, TIMED_PRICE), { dollars: null, missing: [] });
});

test('usage of a turn is added, and usage of the whole session only by what it grew', () => {
  const perTurn = meterWith({ talker: { textOutputPerMillion: 1 } });
  for (const at of [100, 200]) perTurn.record({ model: 'talker', usage: { outputTextTokens: 40 }, at });
  assert.deepEqual(perTurn.report().parts[0].usage, { outputTextTokens: 80 });
  const wholeSession = meterWith({ timed: TIMED_PRICE });
  wholeSession.talkUntil(20);
  wholeSession.talkUntil(60, 10);
  wholeSession.record({ model: 'timed', usage: { seconds: null, pausedSeconds: null }, cumulative: true, at: 61_000 });
  assert.deepEqual(wholeSession.report().parts[0].usage, { seconds: 60, pausedSeconds: 10 }, 'how full the context is, is no amount');
  assertDollars(wholeSession.report().dollars, (50 * 0.05 + 10 * 0.02) / 60);
});

test('a price that changes during a session counts from the next usage, and what was counted stays', () => {
  const meter = meterWith({ timed: TIMED_PRICE }, '2026-12-31');
  meter.talkUntil(60);
  const [before] = meter.report().parts;
  meter.setPrices({ timed: CHEAPER_PRICE }, '2027-01-15');
  assert.deepEqual(meter.report().parts, [before], 'a new price alone adds no line');
  meter.talkUntil(120);
  const { dollars, parts, isPartial } = meter.report();
  assert.deepEqual(parts[0], before);
  assert.deepEqual(
    parts.map(({ since, pricesDate, price, usage }) => ({ since, pricesDate, price, seconds: usage.seconds })),
    [
      { since: 0, pricesDate: '2026-12-31', price: TIMED_PRICE, seconds: 60 },
      { since: 60_000, pricesDate: '2027-01-15', price: CHEAPER_PRICE, seconds: 60 },
    ],
  );
  assertDollars(dollars, 0.09);
  assert.equal(isPartial, false);
  meter.setPrices({ timed: TIMED_PRICE });
  meter.talkUntil(180);
  assert.equal(meter.report().parts.length, 3, 'a price put back opens a line of its own');
});

test('the minimum is charged once, however often the price changes within it', () => {
  const meter = meterWith({ timed: TIMED_PRICE });
  meter.talkUntil(5);
  assertDollars(meter.report().dollars, (15 * 0.05) / 60);
  meter.setPrices({ timed: CHEAPER_PRICE });
  meter.talkUntil(9);
  assertDollars(meter.report().dollars, (5 * 0.05 + 10 * 0.04) / 60);
  meter.talkUntil(30);
  assertDollars(meter.report().dollars, (5 * 0.05 + 25 * 0.04) / 60, 'nothing is added once the minimum is passed');
});

test('each part and model has a line of its own, and one without a price makes the total a part of the cost', () => {
  const meter = meterWith({ voice: { audioOutputPerMillion: 10 } });
  meter.record({ model: 'voice', usage: { outputAudioTokens: 1000 }, at: 100 });
  meter.record({ part: 'transcription', model: 'writer', usage: { seconds: 8 }, at: 150 });
  meter.record({ model: 'voice', usage: { outputAudioTokens: 1000 }, at: 200 });
  const { dollars, parts, isPartial } = meter.report();
  assert.deepEqual(
    parts.map((line) => [line.part, line.model, line.price, line.missing]),
    [
      ['voice', 'voice', { audioOutputPerMillion: 10 }, []],
      ['transcription', 'writer', null, ['activePerMinute']],
    ],
  );
  assert.equal(parts[1].usage.seconds, 8, 'the amount is kept');
  assertDollars(dollars, 0.02);
  assert.equal(isPartial, true);
});

test('a price that arrives late leaves the usage before it without a cost', () => {
  const meter = meterWith({});
  meter.talkUntil(60);
  assert.deepEqual([meter.report().dollars, meter.report().isPartial], [null, false]);
  meter.setPrices({ timed: TIMED_PRICE });
  meter.talkUntil(120);
  const { dollars, parts, isPartial } = meter.report();
  assert.equal(parts[0].dollars, null);
  assertDollars(dollars, 0.05);
  assert.equal(isPartial, true);
});

test('a report is a copy, so a price object the host changes later does not change what was counted', () => {
  const hostPrice = { ...TIMED_PRICE };
  const meter = meterWith({ timed: hostPrice });
  meter.talkUntil(60);
  hostPrice.activePerMinute = 100;
  meter.report().parts[0].usage.seconds = 9999;
  assertDollars(meter.report().dollars, 0.05);
});

test('the id of a price table follows its rates, not their order or its date', () => {
  const idOf = (prices, pricesDate) => createPriceTable({ prices, pricesDate }).pricesId;
  const prices = { first: { activePerMinute: 1, standbyPerMinute: 2 }, second: { textInputPerMillion: 3 } };
  const reordered = { second: { textInputPerMillion: 3 }, first: { standbyPerMinute: 2, activePerMinute: 1 } };
  assert.match(idOf(prices), /^[0-9a-z]+$/);
  assert.equal(idOf(reordered, '2027-01-15'), idOf(prices, '2026-12-31'));
  assert.notEqual(idOf({ ...prices, second: { textInputPerMillion: 4 } }), idOf(prices));
  assert.equal(idOf({ ...prices, third: null }), idOf(prices), 'a model without a price is not in the table');
});

test('a price book holds every built-in price, and a price it was given replaces the whole entry of that model', () => {
  const builtIn = createPriceBook().current();
  assert.deepEqual([builtIn.prices, builtIn.pricesDate], [MODEL_PRICES, PRICE_TABLE_DATE]);
  const given = createPriceBook({ prices: { 'gpt-live-1': { textInputPerMillion: 1 }, 'whisper-1': 'free' }, pricesDate: '2027-01-15' }).current();
  assert.deepEqual(given.prices['gpt-live-1'], { textInputPerMillion: 1 }, 'no minute rate is left behind');
  assert.deepEqual(given.prices['whisper-1'], MODEL_PRICES['whisper-1'], 'what is no price changes nothing');
  assert.equal(given.pricesDate, '2027-01-15');
  assert.notEqual(given.pricesId, builtIn.pricesId);
  assert.equal(createPriceBook({ prices: { mine: { activePerMinute: 1 } } }).current().pricesDate, null, 'prices without a date have none');
  assert.deepEqual(createPriceBook({ prices: { 'whisper-1': null } }).current(), builtIn);
});

test('prices from outside are read model by model, and what cannot be used is named', () => {
  assert.deepEqual(readPrices({ prices: { free: { textInputPerMillion: 0 } }, pricesDate: '2027-01-15' }), {
    prices: { free: { textInputPerMillion: 0 } },
    pricesDate: '2027-01-15',
    problems: [],
  });
  const mixed = readPrices({
    prices: { good: { activePerMinute: 1 }, typo: { activePerMinut: 1 }, text: { activePerMinute: '1' }, below: { activePerMinute: -1 }, none: null },
    pricesDate: 20270115,
  });
  assert.deepEqual([mixed.prices, mixed.pricesDate], [{ good: { activePerMinute: 1 } }, null]);
  assert.deepEqual(mixed.problems, [
    '"pricesDate" is not text',
    'typo: there is no rate called activePerMinut',
    'text: activePerMinute is not a number of 0 or more',
    'below: activePerMinute is not a number of 0 or more',
    'none: not an object with rates',
  ]);
  for (const nothing of [null, 'text', [], {}, { prices: [] }, { 'whisper-1': { activePerMinute: 1 } }]) {
    const { prices, problems } = readPrices(nothing);
    assert.deepEqual([prices, problems.length], [null, 1]);
  }
});

test('new prices replace the earlier ones as a whole, and what cannot be read changes nothing', () => {
  const book = createPriceBook({ prices: { mine: { activePerMinute: 1 } }, pricesDate: '2027-01-15' });
  const builtIn = createPriceBook().current();
  assert.deepEqual(book.set({ prices: { other: { activePerMinute: 2 } }, pricesDate: '2027-02-01' }), []);
  const changed = book.current();
  assert.equal(changed.prices.mine, undefined);
  assert.deepEqual([changed.prices.other, changed.pricesDate], [{ activePerMinute: 2 }, '2027-02-01']);
  assert.equal(book.set({}).length, 1);
  assert.equal(book.current(), changed);
  assert.equal(book.set({ prices: { other: { activePerMinute: 3 }, 'whisper-1': { perMinute: 1 } } }).length, 1);
  assert.deepEqual([book.current().prices.other, book.current().prices['whisper-1']], [{ activePerMinute: 3 }, MODEL_PRICES['whisper-1']]);
  assert.equal(book.set({ prices: { 'whisper-1': { perMinute: 1 } }, pricesDate: '2027-03-01' }).length, 1);
  assert.deepEqual(book.current(), builtIn, 'the date of prices that were all wrong is not put on the built-in ones');
  assert.deepEqual(book.set(null), []);
  assert.deepEqual(book.current(), builtIn);
  assert.deepEqual(book.set({ prices: MODEL_PRICES, pricesDate: PRICE_TABLE_DATE }), []);
  assert.deepEqual(book.current(), builtIn, 'the file the build writes is the built-in table');
});

test('a report is a copy, so changing it changes no later sum', () => {
  const meter = createCostMeter({ currentPrices: () => createPriceTable({ prices: { talker: { activePerMinute: 0.05 } } }) });
  meter.record({ model: 'talker', usage: { seconds: 60 }, at: 0 });
  const [line] = meter.report().parts;
  line.price.activePerMinute = 100;
  line.usage.seconds = 6000;
  assert.equal(meter.report().dollars, 0.05);
});

test('tokens are added up over every model, each once, and a model billed by the minute has none', () => {
  const realtime = { usage: { inputAudioTokens: 100, cachedAudioTokens: 60, inputTextTokens: 20, outputAudioTokens: 40, outputTextTokens: 5 } };
  const delegate = { usage: { inputTextTokens: 400, cacheWriteTextTokens: 10, inputOtherTokens: 3, outputTextTokens: 7, outputOtherTokens: 1 } };
  assert.deepEqual([tokensUsed([realtime, delegate], 'input'), tokensUsed([realtime, delegate], 'output')], [523, 53]);
  assert.deepEqual([tokensUsed([{ usage: { seconds: 30 } }], 'input'), tokensUsed([], 'output')], [null, null]);
});
