import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKeyStore } from '../src/lib/key-store.js';

function createMemoryStore() {
  const values = new Map();
  return {
    getItem: (name) => (values.has(name) ? values.get(name) : null),
    setItem: (name, value) => values.set(name, value),
    removeItem: (name) => values.delete(name),
    size: () => values.size,
  };
}

test('a typed key is kept for the tab only', () => {
  const sessionStore = createMemoryStore();
  const localStore = createMemoryStore();
  const keyStore = createKeyStore({ sessionStore, localStore });
  keyStore.write('openai', 'sk-test');
  assert.equal(keyStore.read('openai'), 'sk-test');
  assert.equal(localStore.size(), 0);
});

test('a key an earlier version remembered is taken out of local storage', () => {
  const localStore = createMemoryStore();
  localStore.setItem('nunchi-voice.key.openai', 'sk-remembered');
  createKeyStore({ sessionStore: createMemoryStore(), localStore }).forgetLasting('openai');
  assert.equal(localStore.size(), 0);
});

test('clearing or writing an empty key removes it', () => {
  const sessionStore = createMemoryStore();
  const localStore = createMemoryStore();
  const keyStore = createKeyStore({ sessionStore, localStore });
  keyStore.write('openai', 'sk-test');
  keyStore.write('openai', '');
  assert.equal(keyStore.read('openai'), '');
  keyStore.write('openai', 'sk-test');
  keyStore.clear('openai');
  assert.equal(sessionStore.size() + localStore.size(), 0);
});

test('a store that refuses the key reports the failure', () => {
  const sessionStore = {
    ...createMemoryStore(),
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  const keyStore = createKeyStore({ sessionStore, localStore: createMemoryStore() });
  assert.equal(keyStore.write('google', 'AIza-new'), false);
  assert.equal(keyStore.read('google'), '');
});
