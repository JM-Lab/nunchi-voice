import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  askForTextResponse,
  createToolReplies,
  functionCallEvent,
  functionCallOutput,
  holdForSpeech,
  isBusy,
  noteResponseEnd,
  noteResponseStart,
  noteToolAnswer,
  noteToolCall,
  takeContinuation,
} from '../src/adapters/tool-replies.js';

const CONTINUE = [{ type: 'response.create' }];

function repliesWithCalls(...callIds) {
  const replies = createToolReplies();
  noteResponseStart(replies, 'resp_1');
  for (const callId of callIds) noteToolCall(replies, 'resp_1', callId);
  return replies;
}

test('the model is asked to go on once, after its response ended and every call in it has an answer', () => {
  const replies = repliesWithCalls('call_1', 'call_2');
  noteToolAnswer(replies, 'call_1');
  assert.deepEqual(takeContinuation(replies), [], 'the response is still open');
  noteResponseEnd(replies, 'resp_1');
  assert.deepEqual(takeContinuation(replies), [], 'one call has no answer');
  assert.equal(isBusy(replies), true);
  noteToolAnswer(replies, 'call_2');
  assert.deepEqual(takeContinuation(replies), CONTINUE);
  assert.deepEqual(takeContinuation(replies), []);
  assert.equal(isBusy(replies), false);
});

test('an answer that arrives while another response is open waits for that response to end', () => {
  const replies = repliesWithCalls('call_1');
  noteResponseEnd(replies, 'resp_1');
  noteResponseStart(replies, 'resp_2');
  noteToolAnswer(replies, 'call_1');
  assert.deepEqual(takeContinuation(replies), []);
  noteResponseEnd(replies, 'resp_2');
  assert.deepEqual(takeContinuation(replies), CONTINUE);
});

test('while the caller is speaking nothing is asked, and the response to that speech reads the answer', () => {
  const replies = repliesWithCalls('call_1');
  noteResponseEnd(replies, 'resp_1');
  holdForSpeech(replies, true);
  noteToolAnswer(replies, 'call_1');
  assert.deepEqual(takeContinuation(replies), []);
  holdForSpeech(replies, false);
  noteResponseStart(replies, 'resp_2');
  noteResponseEnd(replies, 'resp_2');
  assert.deepEqual(takeContinuation(replies), []);
});

test('text typed over a response is answered once, by the response to speech when the caller goes on talking', () => {
  const replies = repliesWithCalls();
  assert.deepEqual(askForTextResponse(replies), [], 'the first response is still open');
  holdForSpeech(replies, true);
  noteResponseEnd(replies, 'resp_1');
  assert.deepEqual(takeContinuation(replies), []);
  holdForSpeech(replies, false);
  noteResponseStart(replies, 'resp_2');
  noteResponseEnd(replies, 'resp_2');
  assert.deepEqual(takeContinuation(replies), []);
  assert.deepEqual(askForTextResponse(replies), CONTINUE, 'nothing is open any more');
});

test('a response without calls asks for nothing', () => {
  const replies = repliesWithCalls();
  noteResponseEnd(replies, 'resp_1');
  assert.deepEqual(takeContinuation(replies), []);
  assert.equal(isBusy(replies), false);
});

test('arguments that are not an object keep their text beside an empty object', () => {
  const eventFor = (argsText) => functionCallEvent({ call_id: 'call_1', name: 'roll_dice', arguments: argsText }, 'model');
  assert.deepEqual(eventFor('{"count":2}'), { type: 'tool.call', callId: 'call_1', name: 'roll_dice', origin: 'model', args: { count: 2 } });
  assert.deepEqual(eventFor('').args, {});
  assert.equal('argsText' in eventFor(''), false);
  for (const broken of ['{"count":', '[1]', 'null']) assert.deepEqual([eventFor(broken).args, eventFor(broken).argsText], [{}, broken]);
});

test('an answer goes out as text, and a failure says it is one', () => {
  const outputFor = (answer) => functionCallOutput({ callId: 'call_1', isError: false, ...answer }).output;
  assert.equal(outputFor({ output: 'sunny' }), 'sunny');
  assert.equal(outputFor({ output: { sky: 'clear' } }), '{"sky":"clear"}');
  assert.equal(outputFor({ output: null }), '');
  assert.equal(outputFor({ output: 'no server', isError: true }), '{"error":"no server"}');
});
