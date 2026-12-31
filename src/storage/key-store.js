const nameFor = (platformId) => `key.${platformId}`;

export function createKeyStore({ tabValues, lastingValues }) {
  const read = (platformId) => tabValues.read(nameFor(platformId)) ?? '';
  const clear = (platformId) => tabValues.remove(nameFor(platformId));

  function write(platformId, value) {
    if (value) return tabValues.write(nameFor(platformId), value);
    clear(platformId);
    return true;
  }

  return { read, write, clear, forgetLasting: (platformId) => lastingValues.remove(nameFor(platformId)) };
}
