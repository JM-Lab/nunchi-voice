import { shortHash } from './values.js';

const HIDDEN_QUERY_PATTERN = /^#q[0-9a-z]+(?:-\d+)?$/;
const COPY_PATTERN = /^#\d+$/;

export function safeAddress(url) {
  if (typeof url !== 'string' || !URL.canParse(url)) return '';
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
  const place = `${parsed.origin}${parsed.pathname}`;
  if (parsed.search) return `${place}#q${shortHash(parsed.search)}`;
  return HIDDEN_QUERY_PATTERN.test(parsed.hash) || COPY_PATTERN.test(parsed.hash) ? `${place}${parsed.hash}` : place;
}

export function hidesQuery(address) {
  return HIDDEN_QUERY_PATTERN.test(new URL(address).hash);
}

export function numberedAddress(address, number) {
  return address.includes('#') ? `${address}-${number}` : `${address}#${number}`;
}
