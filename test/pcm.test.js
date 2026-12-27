import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOCK_SAMPLE_RATE, MOCK_WORD_MS, mockWordAudio, spokenWords } from '../src/adapters/mock/timeline.js';
import { createChunker } from '../src/audio/pcm-capture.js';
import { decodePcm16Base64, downsample, encodePcm16Base64, nextStartTime, peakOf } from '../src/lib/pcm.js';

test('pcm16 survives an encode and decode round trip and clamps out of range samples', () => {
  const decoded = decodePcm16Base64(encodePcm16Base64(Float32Array.from([0, 0.5, -0.5, 1, -1, 2])));
  assert.equal(decoded.length, 6);
  assert.ok(Math.abs(decoded[1] - 0.5) < 0.0001);
  assert.ok(Math.abs(decoded[2] + 0.5) < 0.0001);
  assert.equal(decoded[5], 1, 'a sample above full scale is clamped');
  assert.equal(peakOf(decoded), 1);
});

test('a mock word is real audio of one word length that starts and ends quiet', () => {
  const samples = decodePcm16Base64(mockWordAudio(0));
  assert.equal(samples.length, (MOCK_SAMPLE_RATE * MOCK_WORD_MS) / 1000);
  assert.ok(peakOf(samples) > 0.1, 'loud enough to draw');
  assert.ok(peakOf(samples) < 0.6, 'not clipping');
  assert.ok(Math.abs(samples[0]) < 0.01 && Math.abs(samples.at(-1)) < 0.01);
  assert.notEqual(mockWordAudio(0), mockWordAudio(1), 'neighbouring words differ in pitch');
});

test('chunks are queued back to back and never scheduled in the past', () => {
  assert.equal(nextStartTime(10, 0, 0.05), 10.05);
  assert.equal(nextStartTime(10, 10.4, 0.05), 10.4);
  assert.equal(nextStartTime(10, 9, 0.05), 10.05);
});

test('downsampling averages each window to the target rate', () => {
  const samples = Float32Array.from([0, 0.2, 0.4, 0.6, 0.8, 1]);
  assert.deepEqual(
    Array.from(downsample(samples, 48000, 16000)).map((value) => Number(value.toFixed(3))),
    [0.2, 0.8],
  );
  assert.deepEqual(Array.from(downsample(samples, 16000, 16000)), Array.from(samples));
});

test('the chunker waits for a full chunk, then sends it downsampled as pcm16', () => {
  const sent = [];
  const chunker = createChunker({ sourceRate: 48000, targetRate: 16000, chunkMs: 10, onChunk: (chunk) => sent.push(chunk) });
  chunker.push(new Float32Array(240));
  assert.equal(sent.length, 0);
  chunker.push(new Float32Array(240));
  assert.equal(sent.length, 1);
  assert.equal(decodePcm16Base64(sent[0]).length, 160);
});

test('a recorded line is split across its words by length and a cut keeps only the first words', () => {
  const text = 'Hi there friend';
  const samples = new Float32Array(2400).fill(0.5);
  const voice = new Map([[text, samples]]);
  const whole = spokenWords(text, voice);
  assert.deepEqual(
    whole.words.map((word) => word.piece),
    ['Hi ', 'there ', 'friend'],
  );
  assert.equal(Math.round(whole.durationMs), 100);
  assert.equal(
    whole.words.reduce((sum, word) => sum + decodePcm16Base64(word.audio).length, 0),
    2400,
  );
  assert.equal(Math.round(whole.words[1].offsetMs), 20);
  const cut = spokenWords(text, voice, 2);
  assert.equal(cut.words.length, 2);
  assert.equal(Math.round(cut.durationMs), 60);
  assert.equal(spokenWords('No clip here', voice).durationMs, 3 * MOCK_WORD_MS, 'lines without a clip fall back to tones');
});
