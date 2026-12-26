export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function jsonCopy(value, fallback) {
  try {
    const copy = JSON.parse(JSON.stringify(value));
    return copy ?? fallback;
  } catch {
    return fallback;
  }
}

export function shortHash(text) {
  let hash = 0x811c9dc5;
  for (const character of text) hash = Math.imul(hash ^ character.codePointAt(0), 0x01000193);
  return (hash >>> 0).toString(36);
}

export function codedError(code, message) {
  return Object.assign(new Error(message), { code });
}
