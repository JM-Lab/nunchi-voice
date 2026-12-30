import { isPlainObject } from './plain-object.js';
import { HIDDEN_SECRET } from './secret.js';

const SECRET_NAME =
  /^(pat|pin|otp)$|(^|[_-])(token|secret|password|passwd|passphrase|passcode|pass|pwd|credentials?|authorization|cookie|bearer|jwt|dsn|mnemonic|connection_string|code_verifier|client_assertion|(api|access|secret|private|signing|ssh|encryption|master)[_-]?key)$/i;
const PAGING_TOKEN = /(page|next|prev|previous|continuation|cursor|(?<!a)sync|resume|progress)[_-]token$/i;
const SCHEMAS_BY_NAME = /^(properties|\$defs|definitions)$/;
const ARGUMENT_PIECE_TYPE = /arguments\.delta$/;
const NAME_BEFORE_VALUE = /(?<![\w-])(?:(?<=\\)(?:u0026|[nrt]))?([a-z_][\w-]*)(?:\\{0,15}["'])?[ \t]*[:=][ \t]*/gi;
const OPENING_QUOTE = /\\{0,15}["']/y;
const PLAIN_VALUE = /[[{][^[\]{}]*[\]}]|(?:Bearer +)?(?![[{(])[^\s"'&,;<>\\]*[^\s"'&,;<>{}[\]()\\]/iy;
const HEADER_NAME = /(authorization|cookie)$/i;
const REST_OF_LINE = /(?![[{])[^\r\n"'\\]+/y;
const QUERY_KEY = /((?:[?&]|\\u0026)(?:key|sig|signature|auth)=)([^\s&"'#<>\\]+)/gi;
const ADDRESS_SECRET = /(:\/\/(?:(?=[\w.~+%-]{20,}[:@])|[^/\s:@"']*:))([^/\s@"']+)(?=@)/g;
const MIN_REPEATED_LENGTH = 6;
const MAX_REMEMBERED = 1000;

function isSecretName(name) {
  const snakeName = name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z])([A-Z][a-z])/g, '$1_$2');
  return SECRET_NAME.test(snakeName) && !PAGING_TOKEN.test(snakeName);
}

function writingsOf(secret) {
  const inJson = JSON.stringify(secret).slice(1, -1);
  const inCodes = (signs) => inJson.replace(signs, (sign) => `\\u${sign.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const inForm = new URLSearchParams([['', secret]]).toString().slice(1);
  const inAddress = encodeURIComponent(secret.toWellFormed());
  return [...new Set([inJson.replaceAll('/', '\\/'), inCodes(/[&<>]/g), inCodes(/[^ -~]/g), inJson, inAddress, inForm, secret])];
}

function matchAt(pattern, text, place) {
  pattern.lastIndex = place;
  return pattern.exec(text)?.[0] ?? '';
}

function endOfQuoted(text, from, quote) {
  let end = text.indexOf(quote, from);
  while (end > 0 && text[end - 1] === '\\') end = text.indexOf(quote, end + 1);
  return end === -1 ? text.length : end;
}

export function createRecordSecrets() {
  const seen = new Map();

  function remember(value) {
    if (value !== null && typeof value === 'object') return Object.values(value).forEach(remember);
    const secret = String(value);
    if (secret.length < MIN_REPEATED_LENGTH || HIDDEN_SECRET.includes(secret) || seen.size >= MAX_REMEMBERED) return;
    seen.set(secret, writingsOf(secret));
  }

  function hide(value) {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') return value;
    remember(value);
    return HIDDEN_SECRET;
  }

  function hideInText(value) {
    if (/\d/.test(value)) remember(value);
    return HIDDEN_SECRET;
  }

  function maskNamedValues(text) {
    const pieces = [];
    let shownUpTo = 0;
    for (const { 0: start, 1: name, index } of text.matchAll(NAME_BEFORE_VALUE)) {
      if (index < shownUpTo || !isSecretName(name)) continue;
      const quote = matchAt(OPENING_QUOTE, text, index + start.length);
      const valueAt = index + start.length + quote.length;
      const plainValue = (HEADER_NAME.test(name) && matchAt(REST_OF_LINE, text, valueAt)) || matchAt(PLAIN_VALUE, text, valueAt);
      const value = quote ? text.slice(valueAt, endOfQuoted(text, valueAt, quote)) : plainValue;
      if (!value) continue;
      pieces.push(text.slice(shownUpTo, valueAt), hideInText(value));
      shownUpTo = valueAt + value.length;
    }
    return pieces.join('') + text.slice(shownUpTo);
  }

  function maskText(text) {
    return maskNamedValues(text)
      .replace(QUERY_KEY, (found, start, value) => start + hideInText(value))
      .replace(ADDRESS_SECRET, (found, start, value) => start + hideInText(value));
  }

  function mask(value, holdsSchemas = false) {
    if (typeof value === 'string') return maskText(value);
    if (Array.isArray(value)) return value.map((inner) => mask(inner));
    if (!isPlainObject(value)) return value;
    const shown = Object.entries(value).map(([name, inner]) => {
      const isSchema = holdsSchemas && isPlainObject(inner);
      return [name, isSecretName(name) && !isSchema ? hide(inner) : mask(inner, SCHEMAS_BY_NAME.test(name))];
    });
    if (ARGUMENT_PIECE_TYPE.test(value.type)) shown.push(['delta', HIDDEN_SECRET]);
    return Object.fromEntries(shown);
  }

  function scrub(value) {
    const writings = [...seen.keys()].sort((first, second) => second.length - first.length).flatMap((secret) => seen.get(secret));
    const scrubbed = (inner) => {
      if (typeof inner === 'string') return writings.reduce((shown, writing) => shown.replaceAll(writing, HIDDEN_SECRET), inner);
      if (Array.isArray(inner)) return inner.map(scrubbed);
      if (!isPlainObject(inner)) return inner;
      return Object.fromEntries(Object.entries(inner).map(([name, held]) => [name, scrubbed(held)]));
    };
    return writings.length ? scrubbed(value) : value;
  }

  return { mask, scrub };
}

export function withoutRecordSecrets(record, secrets = createRecordSecrets()) {
  const { events, ...rest } = secrets.mask(record);
  return { ...secrets.scrub(rest), events: events.map((event) => ({ ...event, message: secrets.scrub(event.message) })) };
}
