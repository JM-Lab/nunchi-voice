import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { APP_NAME } from '../src/lib/meta.js';

test('the app reports its name', () => {
  assert.equal(APP_NAME, 'nunchi-voice');
});

test('index.html uses only relative asset paths', async () => {
  const html = await readFile(new URL('../src/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /(src|href)="\//);
});
