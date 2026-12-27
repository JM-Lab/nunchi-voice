import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { loadMockVoice, mockVoiceClipNames } from '../src/adapters/mock/voice-clips.js';
import { mockContentFor } from '../src/i18n/mock-content.js';
import { SUPPORTED_LANGUAGES } from '../src/i18n/index.js';

test('every mock line has a recorded clip in every language', () => {
  for (const language of SUPPORTED_LANGUAGES) {
    for (const { fileName } of mockVoiceClipNames(mockContentFor(language))) {
      assert.ok(existsSync(new URL(`../src/mock-voice/${language}/${fileName}`, import.meta.url)), `${language}/${fileName}`);
    }
  }
});

test('clips load by relative path and map each line to its samples', async () => {
  const content = mockContentFor('en');
  const requested = [];
  const voice = await loadMockVoice('en', content, {
    baseUrl: 'https://cdn.example.test/tools/playground/',
    fetchImpl: async (url) => {
      requested.push(url);
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
    },
    decode: async () => new Float32Array(10),
  });
  assert.ok(
    requested.every((url) => url.startsWith('https://cdn.example.test/tools/playground/mock-voice/en/')),
    'clips load next to the bundle, not the host page',
  );
  assert.equal(voice.get(content.dialogue[0].bot).length, 10);
  assert.equal(voice.size, content.dialogue.length + 3);
  await assert.rejects(loadMockVoice('en', content, { baseUrl: 'https://cdn.example.test/', fetchImpl: async () => ({ ok: false, status: 404 }) }), /HTTP 404/);
});
