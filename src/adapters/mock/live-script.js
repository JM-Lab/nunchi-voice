import { MOCK_TURN_GAP_MS, cutWordCount, groupPieces, latencyForTurn, speakingMs, spokenWords, startingAt, turnEntries, wordPieces } from './timeline.js';

const STARTED_AT_MS = 520;
const FIRST_TURN_AT_MS = 1500;
const CONTEXT_RATIO_PER_TURN = 0.04;
const CLOSED_AFTER_MS = 120;
const USAGE_AFTER_MS = 200;
const DELEGATED_AFTER_MS = 420;
const TOOL_CALL_AFTER_MS = 520;
const DELEGATION_ID = 'item_delegation_1';
const CALL_USAGE = { input_tokens: 420, input_tokens_details: { cached_tokens: 0 }, output_tokens: 24, total_tokens: 444 };
const REPLY_USAGE = { input_tokens: 480, input_tokens_details: { cached_tokens: 0 }, output_tokens: 36, total_tokens: 516 };

function inputEntries(text, startMs) {
  const pieces = groupPieces(wordPieces(text), 2);
  const durationMs = speakingMs(text);
  const pieceMs = durationMs / pieces.length;
  const entries = pieces.map((piece, index) => ({
    delayMs: startMs + Math.round((index + 1) * pieceMs),
    message: {
      type: 'session.input_transcript.delta',
      delta: piece,
      start_ms: Math.round(startMs + index * pieceMs),
      end_ms: Math.round(startMs + (index + 1) * pieceMs),
    },
  }));
  return { entries, stopMs: startMs + durationMs };
}

function outputEntries(text, voice, startMs, spokenCount) {
  const spoken = spokenWords(text, voice, spokenCount);
  const entries = spoken.words.map((word) => {
    const pieceStartMs = startMs + word.offsetMs;
    return {
      delayMs: pieceStartMs,
      message: {
        type: 'session.output_transcript.delta',
        delta: word.piece,
        start_ms: Math.round(pieceStartMs),
        end_ms: Math.round(pieceStartMs + word.durationMs),
      },
      mediaTrackAudio: word.audio,
    };
  });
  return { entries, durationMs: spoken.durationMs };
}

function backendEntry(delayMs, event) {
  return { delayMs, message: { type: 'response.event', delegation_id: DELEGATION_ID, event } };
}

function callEntries(toolScene, startMs) {
  const delegatedAtMs = startMs + DELEGATED_AFTER_MS;
  const callAtMs = delegatedAtMs + TOOL_CALL_AFTER_MS;
  const response = { id: 'resp_mock_1', output: [] };
  const item = {
    id: 'fc_mock_1',
    type: 'function_call',
    status: 'completed',
    call_id: 'call_mock_1',
    name: toolScene.tool,
    arguments: JSON.stringify(toolScene.args),
  };
  const entries = [
    {
      delayMs: delegatedAtMs,
      message: { type: 'session.delegation.created', delegation: { id: DELEGATION_ID, target: 'responses', response_id: response.id } },
    },
    backendEntry(delegatedAtMs + 20, { type: 'response.created', response: { ...response, status: 'in_progress' } }),
    backendEntry(callAtMs, { type: 'response.output_item.done', output_index: 0, item }),
    backendEntry(callAtMs + 20, { type: 'response.completed', response: { ...response, status: 'completed', usage: CALL_USAGE } }),
  ];
  return { entries, callAtMs };
}

function continuedEntries(text, startMs, answeredAtMs) {
  const response = { id: 'resp_mock_2', output: [] };
  const item = { id: 'msg_mock_1', type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] };
  return [
    backendEntry(startMs + 20, { type: 'response.created', response: { ...response, status: 'in_progress' } }),
    backendEntry(answeredAtMs - 60, { type: 'response.output_item.done', output_index: 0, item }),
    backendEntry(answeredAtMs - 40, { type: 'response.completed', response: { ...response, status: 'completed', usage: REPLY_USAGE } }),
  ];
}

export function createLiveMockScript({ dialogue, typedReply, toolScene, voice = null }) {
  let typedCount = 0;
  let answeredCount = 0;
  let toolAnswer = null;
  let resumeAtMs = null;

  function usageMessage(elapsedMs) {
    answeredCount += 1;
    return {
      type: 'session.usage.updated',
      usage: { seconds: Math.round(elapsedMs / 1000) },
      context_window: { usage_ratio: Number((answeredCount * CONTEXT_RATIO_PER_TURN).toFixed(2)) },
    };
  }

  function usageEntry(delayMs) {
    return { delayMs, messageNow: usageMessage };
  }

  function dialogueEntries(startMs = FIRST_TURN_AT_MS) {
    const entries = [];
    let cursorMs = startMs;
    dialogue.forEach((turn, index) => {
      const input = inputEntries(turn.user, cursorMs);
      const spokenCount = turn.bargeIn ? cutWordCount(turn.bot) : wordPieces(turn.bot).length;
      const outputStartMs = input.stopMs + latencyForTurn(index);
      const output = outputEntries(turn.bot, voice, outputStartMs, spokenCount);
      const outputEndMs = outputStartMs + output.durationMs;
      entries.push(...turnEntries({ kept: input.entries, answer: [...output.entries, usageEntry(outputEndMs + USAGE_AFTER_MS)] }));
      cursorMs = turn.bargeIn ? outputEndMs : outputEndMs + MOCK_TURN_GAP_MS;
    });
    return entries;
  }

  function toolSceneEntries() {
    const input = inputEntries(toolScene.user, FIRST_TURN_AT_MS);
    const call = callEntries(toolScene, input.stopMs);
    resumeAtMs = call.callAtMs;
    return [...turnEntries({ kept: input.entries }), ...turnEntries({ kept: call.entries })];
  }

  function toolReplyEntries() {
    const startMs = resumeAtMs;
    const text = toolAnswer.isError ? toolScene.failedBot : toolScene.bot;
    const outputStartMs = startMs + latencyForTurn(0);
    const output = outputEntries(text, voice, outputStartMs, Infinity);
    const nextTurnMs = outputStartMs + output.durationMs + MOCK_TURN_GAP_MS;
    toolAnswer = null;
    resumeAtMs = null;
    const spokenResult = turnEntries({ kept: continuedEntries(text, startMs, outputStartMs), answer: output.entries });
    return startingAt([...spokenResult, ...dialogueEntries(nextTurnMs)], startMs);
  }

  function opening(request) {
    const { session } = request.body;
    const hasToolScene = session.delegation?.responses?.tools?.some((tool) => tool.name === toolScene.tool);
    return [
      { delayMs: STARTED_AT_MS, message: { type: 'session.started', session: { id: 'live_mock_1', ...session } } },
      ...(hasToolScene ? toolSceneEntries() : dialogueEntries()),
    ];
  }

  function typedReplyEntries() {
    typedCount += 1;
    const acknowledged = { delayMs: 30, message: { type: 'session.thinking.appended', event_id: `evt_typed_${typedCount}` } };
    const outputStartMs = latencyForTurn(typedCount);
    const output = outputEntries(typedReply, voice, outputStartMs, Infinity);
    return [acknowledged, ...turnEntries({ answer: [...output.entries, usageEntry(outputStartMs + output.durationMs + USAGE_AFTER_MS)] })];
  }

  function reply(message) {
    if (message.type === 'session.thinking.append') return typedReplyEntries();
    if (message.type === 'response.item.create') toolAnswer = { isError: message.item.output.startsWith('{"error":') };
    if (message.type === 'response.create' && toolAnswer) return toolReplyEntries();
    if (message.type === 'session.close') return [{ delayMs: CLOSED_AFTER_MS, message: { type: 'session.closed', reason: 'close_requested' } }];
    return [];
  }

  return { opening, reply };
}
