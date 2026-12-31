const ID_BYTES = 16;

export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(ID_BYTES));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function newSessionId(startedAt) {
  return `${startedAt}.${newId()}`;
}
