import { AMOUNT_NAMES, RATE_NAMES } from './cost.js';

const ROW_COLUMNS = [
  'sessionId',
  'line',
  'startedAt',
  'updatedAt',
  'platformId',
  'adapterId',
  'part',
  'model',
  'sessionSeconds',
  'dollars',
  'missing',
  'pricesId',
  'pricesDate',
];
const NEEDS_QUOTES = /[",\r\n]/;

function cell(value) {
  const text = Array.isArray(value) ? value.join(' ') : String(value ?? '');
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function usageCsv(rows) {
  const header = [...ROW_COLUMNS, ...AMOUNT_NAMES.map((name) => `usage.${name}`), ...RATE_NAMES.map((name) => `price.${name}`)];
  const lines = rows.map((row) => [
    ...ROW_COLUMNS.map((name) => row[name]),
    ...AMOUNT_NAMES.map((name) => row.usage[name]),
    ...RATE_NAMES.map((name) => row.price?.[name]),
  ]);
  return [header, ...lines].map((values) => `${values.map(cell).join(',')}\r\n`).join('');
}
