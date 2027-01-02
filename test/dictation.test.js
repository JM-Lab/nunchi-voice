import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { createDictation } from '../src/playground/dictation.js';
import { createConversationPanel } from '../src/ui/conversation-panel.js';
import { settle } from './helpers/fake-browser.js';
import { installFakeDom } from './helpers/fake-dom.js';
import { installFakeRecording } from './helpers/fake-recording.js';
import { createManualClock } from './helpers/manual-clock.js';

const dom = installFakeDom();
const translate = createTranslator('en');
let fake;

beforeEach(() => {
  fake = installFakeRecording();
});

function talkWith({ openMicrophone = fake.openMicrophone } = {}) {
  const container = dom.container('section');
  const sent = [];
  const holds = [];
  const panel = createConversationPanel(container, {
    translate,
    onSendText: (text) => sent.push(text) && true,
    onType: () => dictation.forgetProblem(),
    dictation: { onStart: () => dictation.start(), onStop: () => dictation.finish() },
  });
  const clock = createManualClock();
  const dictation = createDictation({
    translate,
    openMicrophone,
    language: () => 'ko-KR',
    messageBox: panel,
    holdMicrophone: (isHeld) => holds.at(-1) !== isHeld && holds.push(isHeld),
    clock,
  });
  dictation.render();
  panel.setTextInput({ supported: true, enabled: true });
  const button = container.descendants().find((node) => node.getAttribute('part') === 'dictate');
  const [problem, hint] = container.querySelectorAll('.hint').slice(-2);
  const press = async () => {
    button.dispatch('click');
    await settle();
  };
  return { container, panel, dictation, clock, sent, holds, button, press, problem, hint, input: container.querySelector('input') };
}

test('spoken words are written after the typed ones, and are sent only when the person sends them', async () => {
  const talk = talkWith();
  assert.equal(talk.button.hidden, false);
  talk.input.value = 'Hello.';
  await talk.press();
  assert.deepEqual([talk.input.readOnly, talk.hint.hidden, talk.button.textContent], [true, false, 'Finish speaking']);
  const [recognition] = fake.recognitions;
  assert.deepEqual([recognition.lang, recognition.tracks], ['ko-KR', fake.microphones]);
  recognition.hear('Are you');
  assert.equal(talk.input.value, 'Hello. Are you');
  talk.container.querySelector('form').dispatch('submit');
  assert.deepEqual(talk.sent, [], 'a sentence that is not finished is not sent');
  fake.recording.lastWords = 'Are you open?';
  await talk.press();
  assert.deepEqual([talk.input.value, talk.input.readOnly, talk.hint.hidden, talk.problem.hidden], ['Hello. Are you open?', false, true, true]);
  assert.equal(fake.microphones[0].isStopped, true);
  talk.container.querySelector('form').dispatch('submit');
  assert.deepEqual(talk.sent, ['Hello. Are you open?']);
});

test('a second press while the last words are still coming does not write the sentence twice', async () => {
  const talk = talkWith();
  talk.input.value = 'Hello.';
  await talk.press();
  fake.recognitions[0].hear('Are you');
  fake.recording.lastWords = 'Are you open?';
  talk.button.dispatch('click');
  await talk.press();
  assert.equal(talk.input.value, 'Hello. Are you open?');
});

test('a long message is not cut off, so the model does not hear the rest of it', async () => {
  const talk = talkWith();
  await talk.press();
  talk.clock.advance(10 * 60_000);
  await settle();
  assert.deepEqual([talk.input.readOnly, talk.holds.at(-1), fake.microphones[0].isStopped], [true, true, false]);
  await talk.press();
  assert.equal(fake.microphones[0].isStopped, true);
});

test('the model does not hear what is said into the message box', async () => {
  const talk = talkWith();
  await talk.press();
  assert.deepEqual(talk.holds, [false, true]);
  await talk.press();
  assert.deepEqual(talk.holds, [false, true, false]);
  assert.equal(talk.problem.textContent, 'No speech was heard. Try again.');
  talk.input.dispatch('input');
  assert.equal(talk.problem.hidden, true, 'typing puts the problem away');
});

test('a session that ends keeps the words heard so far and closes the microphone', async () => {
  const talk = talkWith();
  await talk.press();
  fake.recognitions[0].hear('Are you');
  talk.dictation.drop();
  await settle();
  assert.deepEqual([talk.input.value, talk.input.readOnly, talk.holds.at(-1)], ['Are you', false, false]);
  assert.equal(fake.microphones[0].isStopped, true);
  talk.clock.advance(2000);
  assert.equal(talk.clock.pendingCount(), 0);
});

test('a microphone that is refused says why, and recognition that fails takes the button away', async () => {
  const refused = talkWith({ openMicrophone: () => Promise.reject(new Error('error.microphoneMissing')) });
  await refused.press();
  assert.match(refused.problem.textContent, /No microphone was found/);
  assert.deepEqual([refused.button.hidden, refused.holds.at(-1)], [false, false]);

  const failing = talkWith();
  await failing.press();
  fake.recognitions.at(-1).hear('Are you', true);
  fake.recognitions.at(-1).fire('error', { error: 'network' });
  await settle();
  assert.deepEqual([failing.button.hidden, failing.input.value], [true, 'Are you']);
  assert.match(failing.problem.textContent, /did not work in this browser/);
});

test('a browser that cannot recognize the microphone it is given has no button', () => {
  delete globalThis.SpeechRecognition.available;
  assert.equal(talkWith().button.hidden, true);
});

test('a microphone that opens after the recording was dropped is let go at once', async () => {
  let allow;
  const talk = talkWith({ openMicrophone: () => new Promise((resolve) => (allow = resolve)) });
  await talk.press();
  assert.deepEqual(talk.holds, [false, true]);
  talk.dictation.drop();
  allow(await fake.openMicrophone());
  await settle();
  assert.equal(fake.microphones[0].isStopped, true);
  assert.deepEqual([fake.recognitions.length, talk.hint.hidden, talk.holds.at(-1)], [0, true, false]);
});
