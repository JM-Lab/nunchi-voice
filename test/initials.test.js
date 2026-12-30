import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initialsOf, tintOf } from '../src/lib/initials.js';

function contrastWithWhite(hue, saturation, lightness) {
  const spread = saturation * Math.min(lightness, 1 - lightness);
  const [red, green, blue] = [0, 8, 4].map((offset) => {
    const position = (offset + hue / 30) % 12;
    const channel = lightness - spread * Math.max(-1, Math.min(position - 3, 9 - position, 1));
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05);
}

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

test('white initials read on every tint', () => {
  const styles = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  const [, saturation, lightness] = styles.match(/hsl\(var\(--avatar-hue, \d+\) (\d+)% (\d+)%\)/).map(Number);
  const hues = [...styles.matchAll(/--avatar-hue: (\d+);/g)].map(([, hue]) => Number(hue));
  assert.equal(hues.length, 6);
  for (const hue of hues) assert.ok(contrastWithWhite(hue, saturation / 100, lightness / 100) >= 4.5, `hue ${hue}`);
});
