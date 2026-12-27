const TINT_COUNT = 6;
const NOT_LETTERS = /[^\p{L}\p{N}]+/gu;

export function initialsOf(name) {
  const [first = '?', second = ''] = String(name)
    .split(/\s+/)
    .map((word) => word.replace(NOT_LETTERS, ''))
    .filter(Boolean);
  const letters = [...first];
  if (second) return `${letters[0]}${[...second][0]}`.toUpperCase();
  return `${letters[0].toUpperCase()}${letters[1]?.toLowerCase() ?? ''}`;
}

export function tintOf(name) {
  const total = [...String(name)].reduce((sum, letter) => sum + letter.codePointAt(0), 0);
  return total % TINT_COUNT;
}
