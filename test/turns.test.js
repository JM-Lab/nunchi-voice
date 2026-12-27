import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addBotText,
  addUserText,
  closeBotTurn,
  createTurns,
  finalizeUserTurn,
  markUserTurnAnswered,
  openBotTurn,
  openUserTurn,
  resumeUserTurn,
  stopUserTurn,
  userIsSpeaking,
  userTurnIsOpen,
} from '../src/adapters/turns.js';

const typesOf = (events) => events.map((event) => event.type);

test('a user turn opens, gathers text, stops at the last input and is finalized once', () => {
  const turns = createTurns();
  assert.equal(userTurnIsOpen(turns), false);
  assert.equal(userIsSpeaking(turns), false);
  assert.deepEqual(openUserTurn(turns, { inferred: true, at: 100 }), [{ type: 'vad.start', turnId: 'user-1', inferred: true }]);
  assert.equal(userTurnIsOpen(turns), true);
  assert.equal(userIsSpeaking(turns), true);
  assert.deepEqual(addUserText(turns, 'hel', 200), [{ type: 'user.partial', turnId: 'user-1', delta: 'hel' }]);
  addUserText(turns, 'lo', 300);
  assert.deepEqual(stopUserTurn(turns, { inferred: true }), [{ type: 'vad.stop', turnId: 'user-1', inferred: true, at: 300 }]);
  assert.deepEqual(stopUserTurn(turns, { inferred: true }), [], 'a stopped turn does not stop twice');
  assert.equal(userIsSpeaking(turns), false);
  assert.equal(userTurnIsOpen(turns), true);
  assert.deepEqual(finalizeUserTurn(turns), [{ type: 'user.final', turnId: 'user-1', text: 'hello' }]);
  assert.deepEqual(finalizeUserTurn(turns), []);
  assert.equal(userTurnIsOpen(turns), false);
  assert.equal(openUserTurn(turns, { inferred: false, at: 900 })[0].turnId, 'user-2');
});

test('a stop the server announced carries the server time, not the last input', () => {
  const turns = createTurns();
  openUserTurn(turns, { inferred: false, at: 100 });
  addUserText(turns, 'hi', 250);
  assert.deepEqual(stopUserTurn(turns, { inferred: false, at: 400 }), [{ type: 'vad.stop', turnId: 'user-1', inferred: false, at: 400 }]);
});

test('a turn nobody announced opens and closes without a word about speech', () => {
  const turns = createTurns();
  assert.deepEqual(openUserTurn(turns, { inferred: true, at: 50, announce: false }), []);
  assert.equal(userTurnIsOpen(turns), true);
  assert.equal(userIsSpeaking(turns), false, 'nobody was told it started, so nobody waits for it to stop');
  addUserText(turns, 'written down late', 80);
  assert.deepEqual(stopUserTurn(turns, { inferred: true }), []);
  assert.deepEqual(finalizeUserTurn(turns), [{ type: 'user.final', turnId: 'user-1', text: 'written down late' }]);
});

test('words that arrive after a turn stopped join it without a second stop', () => {
  const turns = createTurns();
  openUserTurn(turns, { inferred: true, at: 50 });
  addUserText(turns, 'first', 80);
  assert.deepEqual(typesOf(openBotTurn(turns)), ['vad.stop', 'audio.out.start']);
  addUserText(turns, ' second', 400);
  assert.equal(userIsSpeaking(turns), false);
  assert.deepEqual(finalizeUserTurn(turns), [{ type: 'user.final', turnId: 'user-1', text: 'first second' }]);
});

test('a caller who goes on talking after the stop moves the end of speech to the later words', () => {
  const turns = createTurns();
  openUserTurn(turns, { inferred: true, at: 50 });
  addUserText(turns, 'first', 80);
  stopUserTurn(turns, { inferred: true });
  resumeUserTurn(turns);
  assert.equal(userIsSpeaking(turns), true);
  addUserText(turns, ' second', 400);
  const events = finalizeUserTurn(turns);
  assert.deepEqual(typesOf(events), ['vad.stop', 'user.final']);
  assert.equal(events[0].at, 400);
  assert.equal(events[1].text, 'first second');
});

test('a caller the model has already answered is not stopped a second time', () => {
  const turns = createTurns();
  markUserTurnAnswered(turns);
  openUserTurn(turns, { inferred: true, at: 50 });
  addUserText(turns, 'first', 80);
  stopUserTurn(turns, { inferred: true });
  resumeUserTurn(turns);
  addUserText(turns, ' second', 400);
  markUserTurnAnswered(turns);
  assert.equal(userIsSpeaking(turns), false);
  assert.deepEqual(typesOf(finalizeUserTurn(turns)), ['user.final']);
});

test('a turn nobody announced stays quiet even when more words join it', () => {
  const turns = createTurns();
  openUserTurn(turns, { inferred: true, at: 50, announce: false });
  resumeUserTurn(turns);
  addUserText(turns, 'late words', 90);
  assert.equal(userIsSpeaking(turns), false);
  assert.deepEqual(typesOf(finalizeUserTurn(turns)), ['user.final']);
});

test('with no turn there is nothing to stop or finalize', () => {
  const turns = createTurns();
  assert.deepEqual(stopUserTurn(turns, { inferred: true }), []);
  assert.deepEqual(finalizeUserTurn(turns), []);
  assert.deepEqual(closeBotTurn(turns), []);
});

test('an answer stops the caller, opens once and closes with everything it said', () => {
  const turns = createTurns();
  openUserTurn(turns, { inferred: true, at: 0 });
  addUserText(turns, 'question', 120);
  assert.deepEqual(typesOf(openBotTurn(turns)), ['vad.stop', 'audio.out.start']);
  assert.deepEqual(openBotTurn(turns), [], 'an open answer is not opened again');
  assert.deepEqual(addBotText(turns, 'Hi', 700), [{ type: 'bot.partial', turnId: 'bot-1', delta: 'Hi' }]);
  addBotText(turns, ' there', 800);
  assert.equal(turns.bot.lastOutputAt, 800);
  assert.deepEqual(closeBotTurn(turns), [
    { type: 'audio.out.end', turnId: 'bot-1' },
    { type: 'bot.final', turnId: 'bot-1', text: 'Hi there' },
  ]);
  assert.equal(turns.bot, null);
  assert.deepEqual(openBotTurn(turns), [{ type: 'audio.out.start', turnId: 'bot-2' }], 'the caller already stopped');
  assert.equal(userTurnIsOpen(turns), true, 'the caller turn waits for its final text');
});
