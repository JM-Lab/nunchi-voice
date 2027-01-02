import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createQuestionDraft } from '../src/playground/question-draft.js';
import { FakeAudioContext, installFakeAudio } from './helpers/fake-audio.js';
import { settle } from './helpers/fake-browser.js';
import { installFakeRecording, removeFakeRecording } from './helpers/fake-recording.js';
import { createManualClock } from './helpers/manual-clock.js';

installFakeAudio();
const SPOKEN = Array.from({ length: 24_000 }, (unused, index) => (index > 6000 && index < 18_000 ? 200 : 0));
const SILENCE = Array.from({ length: 24_000 }, () => 0);
let fake;

beforeEach(() => {
  fake = installFakeRecording({ bytes: SPOKEN });
});

function draftWith({ openMicrophone = fake.openMicrophone } = {}) {
  const clock = createManualClock();
  const context = new FakeAudioContext();
  const draft = createQuestionDraft({ openMicrophone, audioContext: () => context, language: () => 'ko-KR', onChange: () => {}, clock });
  return { draft, clock };
}

async function recorded(draft, { words = '', lastWords = '' } = {}) {
  await draft.record();
  if (words) fake.recognitions.at(-1).hear(words, true);
  fake.recording.lastWords = lastWords;
  await draft.finish();
  await settle();
  return draft.current();
}

test('a recording is written down from the recorded microphone, trimmed, and kept with its words', async () => {
  const { draft } = draftWith();
  await draft.record();
  assert.equal(draft.current().phase, 'listening');
  const [recognition] = fake.recognitions;
  assert.deepEqual(recognition.tracks, fake.microphones, 'it never listens to another microphone');
  assert.equal(recognition.lang, 'ko-KR');
  recognition.hear('Are you');
  assert.equal(draft.current().partial, 'Are you');
  fake.recording.lastWords = 'Are you open?';
  await draft.finish();
  const { phase, text, clip, partial, problemKey } = draft.current();
  assert.deepEqual([phase, text, partial, problemKey], ['typing', 'Are you open?', '', '']);
  assert.equal(clip.mimeType, 'audio/webm');
  assert.equal(clip.durationMs, 460, 'the 500 ms recording is cut to the speech and its margins');
  assert.equal(fake.microphones[0].isStopped, true);
  draft.clear();
  assert.equal(draft.current().clip, null);
});

test('a recording without words is kept for typing them, and one without speech is dropped', async () => {
  const unread = await recorded(draftWith().draft);
  assert.deepEqual([unread.text, unread.problemKey, Boolean(unread.clip)], ['', 'compare.noText', true]);
  fake.recording.bytes = SILENCE;
  const silent = await recorded(draftWith().draft);
  assert.deepEqual([silent.problemKey, silent.clip, silent.canListen], ['dictation.noSpeech', null, true]);
});

test('words without any recorded sound mean another microphone was heard, so voice is off', async () => {
  fake.recording.bytes = SILENCE;
  const elsewhere = await recorded(draftWith().draft, { words: 'someone else' });
  assert.deepEqual([elsewhere.problemKey, elsewhere.canListen], ['dictation.unusable', false]);
});

test('recognition that fails or ends at once turns voice off, and a pause does not', async () => {
  const failing = draftWith().draft;
  await failing.record();
  fake.recognitions.at(-1).fire('error', { error: 'network' });
  await settle();
  assert.deepEqual([failing.current().phase, failing.current().canListen], ['typing', false]);

  const { draft: ending } = draftWith();
  await ending.record();
  fake.recognitions.at(-1).fire('end');
  await settle();
  assert.equal(ending.current().isUnusable, true);

  const { draft: pausing, clock } = draftWith();
  await pausing.record();
  clock.advance(5000);
  fake.recognitions.at(-1).fire('error', { error: 'no-speech' });
  fake.recognitions.at(-1).fire('end');
  assert.equal(fake.recognitions.at(-1).tracks.length, 2, 'it listens on');
  assert.equal(pausing.current().phase, 'listening');
  pausing.clear();
});

test('a recording ends by itself after a minute, and a cleared one leaves nothing', async () => {
  const { draft, clock } = draftWith();
  await draft.record();
  clock.advance(60_000);
  await settle();
  assert.equal(draft.current().phase, 'typing');
  await draft.record();
  draft.clear();
  await settle();
  assert.equal(draft.current().clip, null);
  assert.equal(fake.microphones.at(-1).isStopped, true);
  assert.equal(clock.pendingCount(), 0);
});

test('a question that was typed first is only replaced by a recording that has something', async () => {
  const { draft } = draftWith();
  draft.write('A long question');
  fake.recording.bytes = SILENCE;
  const silent = await recorded(draft);
  assert.deepEqual([silent.text, silent.problemKey], ['A long question', 'dictation.noSpeech']);
  fake.recording.bytes = SPOKEN;
  const unread = await recorded(draft);
  assert.deepEqual([unread.text, unread.problemKey, Boolean(unread.clip)], ['A long question', '', true]);
  await draft.record();
  draft.dropRecording();
  assert.deepEqual([draft.current().phase, draft.current().text, Boolean(draft.current().clip)], ['typing', 'A long question', true]);
  const spoken = await recorded(draft, { lastWords: 'Are you open?' });
  assert.equal(spoken.text, 'Are you open?');
});

test('a microphone that goes away ends the recording with what was heard, and voice stays on', async () => {
  const { draft, clock } = draftWith();
  await draft.record();
  fake.recognitions.at(-1).hear('Are you', true);
  fake.microphones.at(-1).unplug();
  await settle();
  clock.advance(2000);
  await settle();
  const { phase, canListen, text } = draft.current();
  assert.deepEqual([phase, canListen, text], ['typing', true, 'Are you']);
});

test('a refused microphone gives its reason, and an old browser offers typing only', async () => {
  const refused = draftWith({ openMicrophone: () => Promise.reject(new Error('error.microphoneDenied')) }).draft;
  await refused.record();
  assert.deepEqual([refused.current().phase, refused.current().problemKey], ['typing', 'error.microphoneDenied']);
  removeFakeRecording();
  const { draft } = draftWith();
  await draft.record();
  assert.deepEqual([draft.current().isSupported, draft.current().phase], [false, 'typing']);
});
