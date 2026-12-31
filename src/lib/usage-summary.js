import { isPartialCost, sumOfKnown, tokensUsed } from './cost.js';

export const USAGE_PERIODS = ['today', 'week', 'month', 'all'];
export const OTHER_MODELS = 0;
const MODEL_COLOR_COUNT = 8;
const LAST_HOUR = 23;
const DAYS_BEFORE_TODAY = { week: 6, month: 29 };
const MOST_DAYS_SHOWN = 92;
const MINUTE_SECONDS = 60;

const START_OF = {
  hour: (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()),
  day: (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()),
  month: (date) => new Date(date.getFullYear(), date.getMonth()),
};
const SHIFTED = {
  hour: (date, count) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours() + count),
  day: (date, count) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + count),
  month: (date, count) => new Date(date.getFullYear(), date.getMonth() + count),
};

const NOTHING_USED = {
  dollars: 0,
  isPartial: false,
  seconds: 0,
  inputTokens: 0,
  outputTokens: 0,
  tokens: 0,
  dollarsPerMinute: null,
  sessions: 0,
};
const KEY_LENGTHS = { month: 7, day: 10, hour: 13 };
const KEY_PATTERN = /^\d{4}-\d{2}(-\d{2}(T\d{2})?)?$/;

export function dateKey(unit, date) {
  const localTime = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()));
  return localTime.toISOString().slice(0, KEY_LENGTHS[unit]);
}

export function unitOfKey(key) {
  return Object.keys(KEY_LENGTHS).find((unit) => KEY_LENGTHS[unit] === key.length);
}

export function startOfKey(key) {
  const [year, month, day = 1, hour = 0] = key.split(/[-T]/).map(Number);
  return new Date(year, month - 1, day, hour);
}

export function isDateRange(range) {
  const keys = [range?.from, range?.to];
  return keys.every((key) => typeof key === 'string' && KEY_PATTERN.test(key)) && keys[0].length === keys[1].length && keys[0] <= keys[1];
}

function daysBefore(date, count) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - count);
}

function spanOf(period, rows, now) {
  const today = START_OF.day(now);
  if (period === 'today') return { unit: 'hour', first: today, last: new Date(now.getFullYear(), now.getMonth(), now.getDate(), LAST_HOUR) };
  if (period in DAYS_BEFORE_TODAY) return { unit: 'day', first: daysBefore(now, DAYS_BEFORE_TODAY[period]), last: today };
  const earliest = new Date(Math.min(now, ...rows.slice(0, 1).map(({ startedAt }) => new Date(startedAt))));
  const unit = earliest < daysBefore(now, MOST_DAYS_SHOWN - 1) ? 'month' : 'day';
  return { unit, first: START_OF[unit](earliest), last: today };
}

function spanOfRange({ from, to }) {
  const picked = unitOfKey(from);
  const first = startOfKey(from);
  const end = SHIFTED[picked](startOfKey(to), 1);
  const isOneDay = picked === 'day' && from === to;
  const fitsInDays = picked === 'day' || first >= daysBefore(end, MOST_DAYS_SHOWN);
  const unit = picked === 'hour' || isOneDay ? 'hour' : fitsInDays ? 'day' : 'month';
  return { unit, first, last: SHIFTED[unit](end, -1) };
}

function startsIn({ unit, first, last }) {
  const starts = [];
  for (let start = first; start <= last; start = SHIFTED[unit](start, 1)) starts.push(start);
  return starts;
}

function perMinute(dollars, seconds) {
  return dollars !== null && seconds > 0 ? dollars / (seconds / MINUTE_SECONDS) : null;
}

export function totalsOf(rows, secondsOf = ({ sessionSeconds }) => sessionSeconds) {
  const dollars = sumOfKnown(rows.map((row) => row.dollars));
  const seconds = sumOfKnown(rows.map(secondsOf));
  const inputTokens = tokensUsed(rows, 'input');
  const outputTokens = tokensUsed(rows, 'output');
  return {
    dollars,
    isPartial: isPartialCost(dollars, rows),
    seconds,
    inputTokens,
    outputTokens,
    tokens: sumOfKnown([inputTokens, outputTokens]),
    dollarsPerMinute: perMinute(dollars, seconds),
    sessions: new Set(rows.map(({ sessionId }) => sessionId)).size,
  };
}

function modelColors(rows) {
  const models = [...new Set(rows.map(({ model }) => model))];
  return new Map(models.map((model, index) => [model, index < MODEL_COLOR_COUNT ? index + 1 : OTHER_MODELS]));
}

function byColor(rows, colors) {
  const drawingOrder = (color) => (color === OTHER_MODELS ? MODEL_COLOR_COUNT + 1 : color);
  return [...Map.groupBy(rows, ({ model }) => colors.get(model))]
    .map(([color, group]) => ({ color, model: group[0].model, ...totalsOf(group) }))
    .sort((first, second) => drawingOrder(first.color) - drawingOrder(second.color));
}

function modelTable(rows, colors) {
  const secondsOf = ({ sessionSeconds, usage }) => sessionSeconds ?? usage.seconds ?? null;
  return [...Map.groupBy(rows, ({ part, model }) => JSON.stringify([part, model])).values()]
    .map((group) => ({ color: colors.get(group[0].model), model: group[0].model, part: group[0].part, ...totalsOf(group, secondsOf) }))
    .sort((first, second) => (second.dollars ?? -1) - (first.dollars ?? -1));
}

export function summarizeUsage(allRows, { period, now, range = null, model = null }) {
  const colors = modelColors(allRows);
  const span = range ? spanOfRange(range) : spanOf(period, allRows, now);
  const rowsByDate = Map.groupBy(allRows, ({ startedAt }) => dateKey(span.unit, new Date(startedAt)));
  const dates = startsIn(span).map((start) => ({ key: dateKey(span.unit, start), start }));
  const everyModel = dates.flatMap(({ key }) => rowsByDate.get(key) ?? []);
  const buckets = dates.map(({ key, start }) => {
    const rows = (rowsByDate.get(key) ?? []).filter((row) => !model || row.model === model);
    return { key, start, rows, ...totalsOf(rows), models: byColor(rows, colors) };
  });
  const rows = buckets.flatMap((bucket) => bucket.rows);
  return {
    unit: span.unit,
    rows,
    buckets,
    totals: rows.length ? totalsOf(rows) : NOTHING_USED,
    models: byColor(everyModel, colors),
    table: modelTable(everyModel, colors),
  };
}

export function latestSession(rows) {
  if (!rows.length) return null;
  const newest = rows.reduce((latest, row) => (row.updatedAt > latest.updatedAt ? row : latest));
  const sessionRows = rows.filter(({ sessionId }) => sessionId === newest.sessionId);
  const { model } = sessionRows.find(({ part }) => part === 'voice') ?? newest;
  return { model, updatedAt: newest.updatedAt, ...totalsOf(sessionRows) };
}
