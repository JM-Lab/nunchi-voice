import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geminiLiveAdapter } from '../src/adapters/gemini-live.js';
import { openaiLiveAdapter } from '../src/adapters/openai-live.js';
import { openaiRealtimeAdapter } from '../src/adapters/openai-realtime.js';
import { OPENAI_LIVE_DATA } from '../src/data/engines.js';
import { defaultSettings } from '../src/lib/fields.js';

const TOOL = {
  name: 'files__read',
  title: 'Read a file',
  description: 'Read a file.\n  Give the path.',
  inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
  annotations: { readOnlyHint: true },
  sourceId: 'mcp:http://localhost:3000/mcp',
};
const TOOLS = [TOOL];
const CONTINUE = { type: 'response.create' };

function requestWithTools(adapter, settings = {}) {
  return adapter.openRequest({ ...defaultSettings(adapter.fields), ...settings }, { tools: TOOLS });
}

function conversationWith(adapter) {
  const state = adapter.createState();
  return {
    receive: (message) => adapter.normalize(message, state, 0),
    replies: (message) => adapter.replyMessages(message, state),
    answer: (callId, output, isError = false) => adapter.toolAnswerMessages({ callId, name: TOOL.name, output, isError }, state),
    type: (text) => adapter.textMessages(text, state),
  };
}

function functionCall(callId, args = '{"path":"a.txt"}') {
  return { id: `item_${callId}`, type: 'function_call', call_id: callId, name: TOOL.name, arguments: args };
}

test('gemini declares functions by json schema and reports each call and each call it takes back', () => {
  assert.deepEqual(requestWithTools(geminiLiveAdapter).setup.tools, [
    { functionDeclarations: [{ name: TOOL.name, description: TOOL.description, parametersJsonSchema: TOOL.inputSchema }] },
  ]);
  const state = geminiLiveAdapter.createState();
  const calls = geminiLiveAdapter.normalize(
    {
      toolCall: {
        functionCalls: [
          { id: 'f1', name: TOOL.name, args: { path: 'a.txt' } },
          { id: 'f2', name: TOOL.name },
        ],
      },
    },
    state,
    0,
  );
  assert.deepEqual(calls, [
    { type: 'tool.call', callId: 'f1', name: TOOL.name, args: { path: 'a.txt' }, origin: 'model' },
    { type: 'tool.call', callId: 'f2', name: TOOL.name, args: {}, origin: 'model' },
  ]);
  assert.deepEqual(geminiLiveAdapter.normalize({ toolCallCancellation: { ids: ['f2'] } }, state, 0), [{ type: 'tool.cancel', callIds: ['f2'] }]);
});

test('gemini gets the answers of calls that came together in one message, because it calls again when they come one by one', () => {
  const conversation = conversationWith(geminiLiveAdapter);
  const callBoth = {
    toolCall: {
      functionCalls: [
        { id: 'f1', name: TOOL.name },
        { id: 'f2', name: TOOL.name },
      ],
    },
  };
  conversation.receive(callBoth);
  assert.deepEqual(conversation.answer('f2', { lines: 2 }), []);
  assert.deepEqual(conversation.answer('f1', 'no such file', true), [
    {
      toolResponse: {
        functionResponses: [
          { id: 'f2', name: TOOL.name, response: { result: { lines: 2 } } },
          { id: 'f1', name: TOOL.name, response: { error: 'no such file' } },
        ],
      },
    },
  ]);
  conversation.receive(callBoth);
  conversation.receive({ toolCall: { functionCalls: [{ id: 'f3', name: TOOL.name }] } });
  assert.equal(conversation.answer('f3', 'three')[0].toolResponse.functionResponses[0].id, 'f3', 'a later call does not wait for an earlier message');
});

test('gemini does not wait for a call it took back', () => {
  const conversation = conversationWith(geminiLiveAdapter);
  const cancelled = { toolCallCancellation: { ids: ['f2'] } };
  conversation.receive({
    toolCall: {
      functionCalls: [
        { id: 'f1', name: TOOL.name },
        { id: 'f2', name: TOOL.name },
      ],
    },
  });
  conversation.answer('f1', 'one');
  conversation.receive(cancelled);
  assert.deepEqual(
    conversation.replies(cancelled).map((message) => message.toolResponse.functionResponses.map(({ id }) => id)),
    [['f1']],
  );
  conversation.receive({ toolCall: { functionCalls: [{ id: 'f4', name: TOOL.name }] } });
  conversation.receive({ toolCallCancellation: { ids: ['f4'] } });
  assert.deepEqual(conversation.replies({ toolCallCancellation: { ids: ['f4'] } }), [], 'a message with nothing left to answer gets no answer');
});

test('realtime declares flat functions, and settings changed later leave them alone', () => {
  const { session } = requestWithTools(openaiRealtimeAdapter).body;
  assert.deepEqual(session.tools, [{ type: 'function', name: TOOL.name, description: TOOL.description, parameters: TOOL.inputSchema }]);
  assert.equal(session.tool_choice, 'auto');
  assert.equal('tools' in openaiRealtimeAdapter.updateMessages(defaultSettings(openaiRealtimeAdapter.fields))[0].session, false);
});

test('realtime goes on once after two calls in one response, whichever comes last, the answer or the end', () => {
  const answeredLast = conversationWith(openaiRealtimeAdapter);
  answeredLast.receive({ type: 'response.created', response: { id: 'r1' } });
  const [call] = answeredLast.receive({ type: 'response.output_item.done', response_id: 'r1', item: functionCall('c1') });
  assert.deepEqual(call, { type: 'tool.call', callId: 'c1', name: TOOL.name, origin: 'model', args: { path: 'a.txt' } });
  answeredLast.receive({ type: 'response.output_item.done', response_id: 'r1', item: functionCall('c2') });
  const ended = { type: 'response.done', response: { id: 'r1', status: 'completed' } };
  answeredLast.receive(ended);
  assert.deepEqual(answeredLast.replies(ended), []);
  assert.deepEqual(answeredLast.answer('c1', 'one'), [
    { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: 'c1', output: 'one' } },
  ]);
  assert.deepEqual(answeredLast.answer('c2', { two: 2 })[1], CONTINUE);

  const endedLast = conversationWith(openaiRealtimeAdapter);
  endedLast.receive({ type: 'response.created', response: { id: 'r1' } });
  endedLast.receive({ type: 'response.output_item.done', response_id: 'r1', item: functionCall('c1') });
  assert.equal(endedLast.answer('c1', 'one').length, 1);
  endedLast.receive(ended);
  assert.deepEqual(endedLast.replies(ended), [CONTINUE]);
  assert.deepEqual(endedLast.replies(ended), []);
});

test('realtime does not talk over the caller: an answer that comes during speech is left for the next response', () => {
  const talk = conversationWith(openaiRealtimeAdapter);
  talk.receive({ type: 'response.created', response: { id: 'r1' } });
  talk.receive({ type: 'response.output_item.done', response_id: 'r1', item: functionCall('c1') });
  talk.receive({ type: 'response.done', response: { id: 'r1', status: 'completed' } });
  talk.receive({ type: 'input_audio_buffer.speech_started', item_id: 'u2' });
  assert.equal(talk.answer('c1', 'one').length, 1);
  talk.receive({ type: 'input_audio_buffer.speech_stopped', item_id: 'u2' });
  talk.receive({ type: 'response.created', response: { id: 'r2' } });
  const ended = { type: 'response.done', response: { id: 'r2', status: 'completed' } };
  talk.receive(ended);
  assert.deepEqual(talk.replies(ended), []);
});

test('realtime answers text typed over a tool call first, and goes on with the tool after that', () => {
  const talk = conversationWith(openaiRealtimeAdapter);
  const endOf = (id, status) => ({ type: 'response.done', response: { id, status } });
  const repliesToEnd = (ended) => {
    talk.receive(ended);
    return talk.replies(ended);
  };
  talk.receive({ type: 'response.created', response: { id: 'r1' } });
  talk.receive({ type: 'response.output_item.done', response_id: 'r1', item: functionCall('c1') });
  assert.equal(talk.type('hello').at(-1).type, 'conversation.item.create');
  assert.deepEqual(repliesToEnd(endOf('r1', 'cancelled')), [CONTINUE]);
  talk.receive({ type: 'response.created', response: { id: 'r2' } });
  assert.equal(talk.answer('c1', 'one').length, 1, 'the answer to the text is not cut by the tool');
  assert.deepEqual(repliesToEnd(endOf('r2', 'completed')), [CONTINUE]);
});

test('an output item that is not a function call is no tool call', () => {
  const talk = conversationWith(openaiRealtimeAdapter);
  assert.deepEqual(talk.receive({ type: 'response.output_item.done', response_id: 'r1', item: { type: 'message' } }), []);
  const backend = conversationWith(openaiLiveAdapter);
  assert.deepEqual(backend.receive({ type: 'response.event', delegation_id: 'd1', event: { type: 'response.output_text.delta', delta: 'x' } }), []);
});

test('gpt-live gives the tools to the delegation model and lists them in the prompt', () => {
  const { session } = requestWithTools(openaiLiveAdapter, { instructions: 'Be brief.' }).body;
  assert.equal(session.delegation.type, 'responses');
  assert.equal(session.delegation.responses.model, OPENAI_LIVE_DATA.delegationModel);
  assert.deepEqual(session.delegation.responses.tools, [{ type: 'function', name: TOOL.name, description: TOOL.description, parameters: TOOL.inputSchema }]);
  assert.equal('tools' in session, false);
  assert.ok(
    session.instructions.startsWith('Be brief.\n\nDelegation policy:\nBackend tools:\n- files__read: Read a file. Give the path.\n'),
    session.instructions,
  );
  assert.match(session.instructions, /Delegate to the backend when/);
  assert.equal(requestWithTools(openaiLiveAdapter, { delegationModel: 'gpt-6-sol' }).body.session.delegation.responses.model, 'gpt-6-sol');
  assert.match(requestWithTools(openaiLiveAdapter, { model: 'gpt-live-1' }).body.session.instructions, /Generate <\|SpawnThinking\|> when/);
  const ownPolicy = 'Backend tools:\n- Files: read them.';
  assert.equal(requestWithTools(openaiLiveAdapter, { instructions: ownPolicy }).body.session.instructions, ownPolicy);
});

test('gpt-live reads calls from the wrapped backend events and shows the backend as working until it is done', () => {
  const talk = conversationWith(openaiLiveAdapter);
  const backend = (event) => ({ type: 'response.event', delegation_id: 'd1', event });
  assert.deepEqual(talk.receive({ type: 'session.delegation.created', delegation: { id: 'd1', target: 'responses', response_id: 'r1' } }), []);
  assert.deepEqual(talk.receive(backend({ type: 'response.created', response: { id: 'r1' } })), [{ type: 'work.start' }]);
  const [call] = talk.receive(backend({ type: 'response.output_item.done', item: functionCall('c1') }));
  assert.deepEqual(call, { type: 'tool.call', callId: 'c1', name: TOOL.name, origin: 'delegate', args: { path: 'a.txt' } });
  assert.deepEqual(talk.receive(backend({ type: 'response.completed', response: { id: 'r1', output: [] } })), [], 'still waiting for the tool');
  assert.deepEqual(talk.answer('c1', 'one'), [
    { type: 'response.item.create', item: { type: 'function_call_output', call_id: 'c1', output: 'one' } },
    CONTINUE,
  ]);
  assert.deepEqual(talk.receive(backend({ type: 'response.created', response: { id: 'r2' } })), []);
  const ended = backend({ type: 'response.completed', response: { id: 'r2', output: [] } });
  assert.deepEqual(talk.receive(ended), [{ type: 'work.end' }]);
  assert.deepEqual(talk.replies(ended), []);
});

test('a backend that fails says why', () => {
  const talk = conversationWith(openaiLiveAdapter);
  talk.receive({ type: 'response.event', delegation_id: 'd1', event: { type: 'response.created', response: { id: 'r1' } } });
  const events = talk.receive({
    type: 'response.event',
    delegation_id: 'd1',
    event: { type: 'response.failed', response: { id: 'r1', error: { message: 'Model is overloaded.' } } },
  });
  assert.deepEqual(events, [{ type: 'error', message: 'Model is overloaded.' }, { type: 'work.end' }]);
});
