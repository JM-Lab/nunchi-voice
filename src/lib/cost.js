import { MODEL_PRICES, PRICE_TABLE_DATE } from '../data/engines.js';
import { isPlainObject } from './plain-object.js';

const MILLION_TOKENS = 1_000_000;
const MINUTE_SECONDS = 60;

const BILLED_AMOUNTS = [
  { rate: 'audioInputPerMillion', per: MILLION_TOKENS, amount: 'inputAudioTokens', without: ['cachedAudioTokens'], tokens: 'input' },
  { rate: 'cachedAudioInputPerMillion', per: MILLION_TOKENS, amount: 'cachedAudioTokens', upTo: 'inputAudioTokens', otherwise: 'audioInputPerMillion' },
  { rate: 'textInputPerMillion', per: MILLION_TOKENS, amount: 'inputTextTokens', without: ['cachedTextTokens', 'cacheWriteTextTokens'], tokens: 'input' },
  { rate: 'cachedTextInputPerMillion', per: MILLION_TOKENS, amount: 'cachedTextTokens', upTo: 'inputTextTokens', otherwise: 'textInputPerMillion' },
  { rate: 'cacheWriteTextInputPerMillion', per: MILLION_TOKENS, amount: 'cacheWriteTextTokens', upTo: 'inputTextTokens' },
  { rate: 'otherInputPerMillion', per: MILLION_TOKENS, amount: 'inputOtherTokens', tokens: 'input' },
  { rate: 'audioOutputPerMillion', per: MILLION_TOKENS, amount: 'outputAudioTokens', tokens: 'output' },
  { rate: 'textOutputPerMillion', per: MILLION_TOKENS, amount: 'outputTextTokens', tokens: 'output' },
  { rate: 'otherOutputPerMillion', per: MILLION_TOKENS, amount: 'outputOtherTokens', tokens: 'output' },
  { rate: 'activePerMinute', per: MINUTE_SECONDS, amount: 'seconds', without: ['pausedSeconds'] },
  { rate: 'standbyPerMinute', per: MINUTE_SECONDS, amount: 'pausedSeconds', upTo: 'seconds', otherwise: 'activePerMinute' },
];
export const AMOUNT_NAMES = BILLED_AMOUNTS.map(({ amount }) => amount);
export const RATE_NAMES = [...BILLED_AMOUNTS.map(({ rate }) => rate), 'minimumBilledSeconds'];

function numbersIn(values) {
  return isPlainObject(values) ? Object.fromEntries(Object.entries(values).filter(([, value]) => Number.isFinite(value))) : {};
}

function billedAmountsIn(usage) {
  return Object.fromEntries(Object.entries(numbersIn(usage)).filter(([name]) => AMOUNT_NAMES.includes(name)));
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

export function sumOfKnown(values) {
  const known = values.filter((value) => value !== null);
  return known.length ? sum(known) : null;
}

function quantityOf({ amount, without, upTo }, amounts) {
  if (without) return Math.max(0, amounts[amount] - sum(without.map((name) => amounts[name] ?? 0)));
  if (upTo) return Math.min(amounts[amount], amounts[upTo] ?? 0);
  return amounts[amount];
}

function chargesFor(amounts, price) {
  const rates = numbersIn(price);
  return BILLED_AMOUNTS.filter(({ amount }) => amount in amounts).map((billed) => ({
    rateName: billed.otherwise ?? billed.rate,
    quantity: quantityOf(billed, amounts),
    dollarsPerUnit: rates[billed.rate] ?? rates[billed.otherwise] ?? null,
    per: billed.per,
  }));
}

function isLeftOut({ dollarsPerUnit, quantity }) {
  return dollarsPerUnit === null && quantity > 0;
}

function priceAmounts(amounts, price) {
  const charges = chargesFor(amounts, price);
  const priced = charges.filter(({ dollarsPerUnit }) => dollarsPerUnit !== null);
  const unpriced = charges.filter(isLeftOut);
  const isCountable = priced.some(({ quantity }) => quantity > 0) || (priced.length > 0 && unpriced.length === 0);
  return {
    dollars: isCountable ? sum(priced.map(({ quantity, dollarsPerUnit, per }) => (quantity * dollarsPerUnit) / per)) : null,
    missing: [...new Set(unpriced.map(({ rateName }) => rateName))],
  };
}

function withMinimum(amounts, price, totalSeconds) {
  const shortfall = Math.max(0, (numbersIn(price).minimumBilledSeconds ?? 0) - totalSeconds);
  return { ...amounts, seconds: (amounts.seconds ?? 0) + shortfall };
}

export function priceUsage(usage, price) {
  const amounts = billedAmountsIn(usage);
  return priceAmounts('seconds' in amounts ? withMinimum(amounts, price, amounts.seconds) : amounts, price);
}

export function amountsLeftOut({ usage, price }) {
  const quantities = {};
  for (const { rateName, quantity } of chargesFor(billedAmountsIn(usage), price).filter(isLeftOut))
    quantities[rateName] = (quantities[rateName] ?? 0) + quantity;
  return quantities;
}

export function tokensUsed(parts, direction) {
  const amountNames = BILLED_AMOUNTS.filter(({ tokens }) => tokens === direction).map(({ amount }) => amount);
  const counts = parts.flatMap(({ usage }) => amountNames.map((name) => usage[name]).filter(Number.isFinite));
  return counts.length ? sum(counts) : null;
}

export function isPartialCost(dollars, parts) {
  return dollars !== null && parts.some(({ missing }) => missing.length > 0);
}

function shortHash(text) {
  let hash = 0x811c9dc5;
  for (const character of text) hash = Math.imul(hash ^ character.codePointAt(0), 0x01000193);
  return (hash >>> 0).toString(36);
}

function sortedEntries(values) {
  return Object.entries(values).sort(([first], [second]) => (first < second ? -1 : 1));
}

function problemsOf(model, price) {
  if (!isPlainObject(price)) return [`${model}: not an object with rates`];
  return Object.entries(price).flatMap(([name, rate]) => {
    if (!RATE_NAMES.includes(name)) return [`${model}: there is no rate called ${name}`];
    return Number.isFinite(rate) && rate >= 0 ? [] : [`${model}: ${name} is not a number of 0 or more`];
  });
}

export function readPrices(given) {
  if (!isPlainObject(given) || !isPlainObject(given.prices)) return { prices: null, pricesDate: null, problems: ['"prices" is missing or is not an object'] };
  const { prices, pricesDate = null } = given;
  const hasReadableDate = pricesDate === null || typeof pricesDate === 'string';
  const usable = Object.entries(prices).filter(([model, price]) => problemsOf(model, price).length === 0);
  return {
    prices: pricedModelsIn(Object.fromEntries(usable)),
    pricesDate: hasReadableDate ? pricesDate : null,
    problems: [...(hasReadableDate ? [] : ['"pricesDate" is not text']), ...Object.entries(prices).flatMap(([model, price]) => problemsOf(model, price))],
  };
}

function pricedModelsIn(prices) {
  if (!isPlainObject(prices)) return {};
  const pricedModels = Object.entries(prices).filter(([, price]) => isPlainObject(price));
  return Object.fromEntries(pricedModels.map(([model, price]) => [model, { ...price }]));
}

export function createPriceTable({ prices, pricesDate = null }) {
  const pricedModels = pricedModelsIn(prices);
  const pricesId = shortHash(JSON.stringify(sortedEntries(pricedModels).map(([model, price]) => [model, sortedEntries(price)])));
  return { pricesId, pricesDate, prices: pricedModels };
}

export function createPriceBook(given = {}) {
  let table = null;

  function set(nextPrices) {
    const received = readPrices(nextPrices ?? { prices: {} });
    if (!received.prices) return received.problems;
    const pricesDate = Object.keys(received.prices).length ? received.pricesDate : PRICE_TABLE_DATE;
    table = createPriceTable({ prices: { ...MODEL_PRICES, ...received.prices }, pricesDate });
    return received.problems;
  }

  set(null);
  set({ ...given, prices: given.prices ?? {} });
  return { current: () => table, set };
}

export function createCostMeter({ currentPrices }) {
  const lines = [];
  const highestAmounts = new Map();
  const lastReportAt = new Map();

  function growthOf(part, amounts) {
    const before = highestAmounts.get(part) ?? {};
    const highest = Object.fromEntries(Object.entries(amounts).map(([name, amount]) => [name, Math.max(amount, before[name] ?? 0)]));
    highestAmounts.set(part, { ...before, ...highest });
    return Object.fromEntries(Object.entries(highest).map(([name, amount]) => [name, amount - (before[name] ?? 0)]));
  }

  function lineFor(part, model) {
    const { pricesId, pricesDate, prices } = currentPrices();
    const last = lines.findLast((line) => line.part === part);
    if (last?.model === model && last.pricesId === pricesId) return last;
    const price = prices[model] ? { ...prices[model] } : null;
    const line = { part, model, pricesId, pricesDate, since: lastReportAt.get(part) ?? 0, price, usage: {} };
    lines.push(line);
    return line;
  }

  function record({ part = 'voice', model, usage, cumulative = false, at }) {
    const amounts = billedAmountsIn(usage);
    const { usage: totals } = lineFor(part, model);
    for (const [name, amount] of Object.entries(cumulative ? growthOf(part, amounts) : amounts)) totals[name] = (totals[name] ?? 0) + amount;
    lastReportAt.set(part, at);
  }

  function billedAmountsOf(line) {
    const sameModel = lines.filter(({ model }) => model === line.model);
    if (line !== sameModel.at(-1)) return line.usage;
    const secondsByLine = sameModel.flatMap(({ usage }) => usage.seconds ?? []);
    return secondsByLine.length ? withMinimum(line.usage, line.price, sum(secondsByLine)) : line.usage;
  }

  function report() {
    const parts = lines.map((line) => ({
      ...line,
      price: line.price && { ...line.price },
      usage: { ...line.usage },
      ...priceAmounts(billedAmountsOf(line), line.price),
    }));
    const dollars = sumOfKnown(parts.map((line) => line.dollars));
    return { dollars, parts, isPartial: isPartialCost(dollars, parts) };
  }

  return { record, report };
}
