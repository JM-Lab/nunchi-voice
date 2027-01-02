import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withoutSecretText } from '../src/lib/secret.js';
import { usableStorage } from '../src/storage/usable-storage.js';

test('a storage the browser lets us read is used as it is', () => {
  const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  assert.equal(
    usableStorage(() => store),
    store,
  );
});

test('a blocked or missing storage becomes a memory one so the playground still mounts', () => {
  const blocked = [
    () => {
      throw new Error('SecurityError');
    },
    () => undefined,
    () => ({
      getItem: () => {
        throw new Error('SecurityError');
      },
    }),
  ];
  for (const readStore of blocked) {
    const store = usableStorage(readStore);
    assert.equal(store.getItem('theme'), null);
    store.setItem('theme', 'dark');
    assert.equal(store.getItem('theme'), 'dark');
    store.removeItem('theme');
    assert.equal(store.getItem('theme'), null);
  }
});

test('a secret is taken out of every text inside a value, and other values are kept', () => {
  const body = { error: { message: 'bad key sk-secret-1', code: 401 }, hints: ['sk-secret-1 again', null], ok: false };
  assert.deepEqual(withoutSecretText(body, 'sk-secret-1'), {
    error: { message: 'bad key [REDACTED]', code: 401 },
    hints: ['[REDACTED] again', null],
    ok: false,
  });
  assert.equal(withoutSecretText('plain', ''), 'plain');
  assert.equal(withoutSecretText(undefined, 'sk-secret-1'), undefined);
});
