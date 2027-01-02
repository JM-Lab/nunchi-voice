import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANSWER_WORDS } from '../src/i18n/answer-words.js';
import { createTranslator } from '../src/i18n/index.js';
import { createAnswerReader } from '../src/lib/answer-meaning.js';

const meaningOf = createAnswerReader(ANSWER_WORDS);

function expectMeaning(meaning, sentences) {
  for (const sentence of sentences) assert.equal(meaningOf(sentence), meaning, sentence);
}

test('a clear yes and a clear no are told apart', () => {
  expectMeaning('yes', ['Yes.', 'Yeah, go ahead!', 'OK', 'Yes, please go ahead and look it up for me.', 'No problem, do it.', 'Sure, why not.']);
  expectMeaning('no', ['No, not now, thanks.', 'No, please do not do that, I changed my mind.', 'Please don\u2019t.', 'Never mind.', 'Nope']);
});

test('a no beats a yes in the same words, and a question or other words are neither', () => {
  expectMeaning('no', ['Yes, but not now.', 'Okay, never mind.', "No, don't go ahead."]);
  expectMeaning('unclear', ['', 'Order seven.', 'Yes?', 'No, which one is it?', "I don't know.", 'Nothing yesterday']);
});

test('the words the buttons say for the person mean what they say, in both languages', () => {
  for (const language of ['en', 'ko']) {
    const translate = createTranslator(language);
    expectMeaning('yes', [translate('tool.say.allow')]);
    expectMeaning('no', [translate('tool.say.deny')]);
  }
});

test('korean answers are read by whole words', () => {
  expectMeaning('yes', ['\ub124.', '\ub124, \ud574 \uc8fc\uc138\uc694.', '\uc751, \uadf8\ub798']);
  expectMeaning('no', [
    '\uc544\ub2c8\uc694, \uad1c\ucc2e\uc544\uc694.',
    '\ud558\uc9c0 \ub9c8\uc138\uc694',
    '\uc548 \ud560\ub798\uc694',
    '\ub098\uc911\uc5d0 \ud560\uac8c\uc694, \uc9c0\uae08 \ub9d0\uace0\uc694 \uc544\ub2c8',
  ]);
  expectMeaning('unclear', ['\uc608\uc57d \uc2dc\uac04\uc774\uc694', '\uc5b4\ub290 \uad81\uc774\uc694?', '\uad1c\ucc2e\uc544\uc694']);
});

test('every listed yes and no is read as one, whatever the other languages say', () => {
  const phrases = (text) =>
    text
      .split(',')
      .map((phrase) => phrase.trim())
      .filter(Boolean);
  for (const { yes, no, neither } of ANSWER_WORDS) {
    expectMeaning('yes', phrases(yes));
    expectMeaning('no', phrases(no));
    for (const phrase of phrases(neither)) assert.notEqual(meaningOf(phrase), 'no', phrase);
  }
});
