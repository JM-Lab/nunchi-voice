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

test('a key stays in session storage unless remember is on', () => {
  const sessionStore = createMemoryStore();
  const localStore = createMemoryStore();
  const keyStore = createKeyStore({ sessionStore, localStore });
  keyStore.write('openai', 'sk-test', false);
  assert.equal(keyStore.read('openai'), 'sk-test');
  assert.equal(keyStore.isRemembered('openai'), false);
  assert.equal(localStore.size(), 0);
  keyStore.write('openai', 'sk-test', true);
  assert.equal(keyStore.isRemembered('openai'), true);
  assert.equal(sessionStore.size(), 0, 'switching to remember moves the key');
});

test('clearing or writing an empty key removes it from both stores', () => {
  const sessionStore = createMemoryStore();
  const localStore = createMemoryStore();
  const keyStore = createKeyStore({ sessionStore, localStore });
  keyStore.write('openai', 'sk-test', true);
  keyStore.write('openai', '', false);
  assert.equal(keyStore.read('openai'), '');
  keyStore.write('openai', 'sk-test', false);
  keyStore.clear('openai');
  assert.equal(sessionStore.size() + localStore.size(), 0);
});

test('a store that refuses the key keeps the key that was there and reports the failure', () => {
  const sessionStore = createMemoryStore();
  const localStore = {
    ...createMemoryStore(),
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  const keyStore = createKeyStore({ sessionStore, localStore });
  assert.equal(keyStore.write('google', 'AIza-old', false), true);
  assert.equal(keyStore.write('google', 'AIza-new', true), false);
  assert.equal(keyStore.read('google'), 'AIza-old', 'the old key is not lost');
});
