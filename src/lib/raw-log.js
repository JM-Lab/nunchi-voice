export function isQuietEntry(entry) {
  return entry.audio === true || Object.keys(entry.message).length === 0;
}

export function shortenLongStrings(value, { over, keep }) {
  if (typeof value === 'string') return value.length > over ? `${value.slice(0, keep)}... (${value.length} chars)` : value;
  if (Array.isArray(value)) return value.map((inner) => shortenLongStrings(inner, { over, keep }));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([name, inner]) => [name, shortenLongStrings(inner, { over, keep })]));
  }
  return value;
}
