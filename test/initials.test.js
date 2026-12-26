import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialsOf, tintOf } from '../src/lib/initials.js';

test('a name is shortened to two letters: one of each of its first two words, or the first two of its only word, as a host name is', () => {
  assert.equal(initialsOf('Hugging Face'), 'HF');
  assert.equal(initialsOf('microsoft learn docs'), 'ML');
  assert.equal(initialsOf('GitHub'), 'Gi');
  assert.equal(initialsOf('localhost:3001'), 'Lo');
  assert.equal(initialsOf('huggingface.co'), 'Hu');
  assert.equal(initialsOf('- my shop'), 'MS');
  assert.equal(initialsOf('x'), 'X');
  assert.equal(initialsOf(''), '?');
  assert.equal(initialsOf('\uc8fc\ubb38 \uc11c\ubc84'), '\uc8fc\uc11c', 'letters of any script count');
});

test('a name always gets the same one of six tints', () => {
  assert.equal(tintOf('Hugging Face'), tintOf('Hugging Face'));
  for (const name of ['a', 'Shop', 'localhost:3001', '\uc8fc\ubb38']) assert.ok(tintOf(name) >= 0 && tintOf(name) < 6, name);
  assert.notEqual(tintOf('a'), tintOf('b'));
});
