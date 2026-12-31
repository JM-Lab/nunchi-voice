import { MODEL_PRICES } from '../../data/engines.js';
import { MOCK_TURN_GAP_MS, cutWordCount, groupPieces, latencyForTurn, speakingMs, spokenWords, startingAt, turnEntries, wordPieces } from './timeline.js';

const FIRST_TURN_AT_MS = 1400;
const TOOL_CALL_AFTER_MS = 480;
const CUT_AFTER_MS = 80;

function transcriptionUsage(model, durationMs, pieceCount) {
  if (!MODEL_PRICES[model]?.audioInputPerMillion) return { type: 'duration', seconds: Math.ceil(durationMs / 1000) };
  const inputTokens = Math.round(durationMs / 100);
  const outputTokens = pieceCount * 3;
  return {
    type: 'tokens',
    input_tokens: inputTokens,
    input_token_details: { audio_tokens: inputTokens, text_tokens: 0 },
    output_tokens: outputTokens,
    total_tokens: inputTokens + outputTokens,
  };
}

function userTurnEntries({ text, startMs, itemId, currentTranscriptionModel }) {
  const pieces = groupPieces(wordPieces(text), 2);
  const durationMs = speakingMs(text);
  const stopMs = startMs + durationMs;
  const entries = [{ delayMs: startMs, message: { type: 'input_audio_buffer.speech_started', item_id: itemId, audio_start_ms: startMs } }];
  pieces.forEach((piece, index) => {
    const delayMs = startMs + Math.round(((index + 1) * durationMs) / pieces.length);
    entries.push({ delayMs, message: { type: 'conversation.item.input_audio_transcription.delta', item_id: itemId, content_index: 0, delta: piece } });
  });
  const transcribed = { type: 'conversation.item.input_audio_transcription.completed', item_id: itemId, content_index: 0, transcript: text };
  entries.push(
    { delayMs: stopMs, message: { type: 'input_audio_buffer.speech_stopped', item_id: itemId, audio_end_ms: stopMs } },
    { delayMs: stopMs + 20, message: { type: 'input_audio_buffer.committed', item_id: itemId } },
    {
      delayMs: stopMs + 260,
      message: transcribed,
      messageNow: () => ({ ...transcribed, usage: transcriptionUsage(currentTranscriptionModel(), durationMs, pieces.length) }),
    },
  );
  return { entries, stopMs, inputTokens: Math.round(durationMs / 100) };
}

function cancelledEntry({ delayMs, responseId, reason, usage }) {
  const response = { id: responseId, status: 'cancelled', status_details: { type: 'cancelled', reason }, usage };
  return { delayMs, message: { type: 'response.done', response } };
}

function responseEntries({ text, voice, startMs, latencyMs, responseId, itemId, inputTokens, cutAfterWords = null }) {
  const spoken = spokenWords(text, voice, cutAfterWords ?? Infinity);
  const firstAudioMs = startMs + latencyMs;
  const endMs = firstAudioMs + spoken.durationMs;
  const ids = { response_id: responseId, item_id: itemId, output_index: 0, content_index: 0 };
  const entries = [{ delayMs: startMs + 40, message: { type: 'response.created', response: { id: responseId, status: 'in_progress' } } }];
  for (const word of spoken.words) {
    const delayMs = firstAudioMs + word.offsetMs;
    entries.push(
      { delayMs, message: { type: 'response.output_audio.delta', ...ids, delta: word.audio } },
      { delayMs: delayMs + 5, message: { type: 'response.output_audio_transcript.delta', ...ids, delta: word.piece } },
    );
  }
  const usage = {
    input_token_details: { audio_tokens: inputTokens, text_tokens: 120 },
    output_token_details: { audio_tokens: Math.round(spoken.durationMs / 50), text_tokens: spoken.words.length * 2 },
  };
  const cutEntries = [cancelledEntry({ delayMs: CUT_AFTER_MS, responseId, reason: 'client_cancelled', usage })];
  if (cutAfterWords !== null) {
    entries.push(cancelledEntry({ delayMs: endMs + 10, responseId, reason: 'turn_detected', usage }));
    return { entries, endMs, cutEntries };
  }
  entries.push(
    { delayMs: endMs, message: { type: 'response.output_audio.done', ...ids } },
    { delayMs: endMs + 10, message: { type: 'response.output_audio_transcript.done', ...ids, transcript: text } },
    { delayMs: endMs + 30, message: { type: 'response.done', response: { id: responseId, status: 'completed', usage } } },
  );
  return { entries, endMs, cutEntries };
}

function callEntries({ toolScene, startMs, responseId, inputTokens }) {
  const callAtMs = startMs + TOOL_CALL_AFTER_MS;
  const item = {
    id: 'item_call_1',
    type: 'function_call',
    status: 'completed',
    call_id: 'call_mock_1',
    name: toolScene.tool,
    arguments: JSON.stringify(toolScene.args),
  };
  const usage = { input_token_details: { audio_tokens: inputTokens, text_tokens: 160 }, output_token_details: { audio_tokens: 0, text_tokens: 18 } };
  const entries = [
    { delayMs: startMs + 40, message: { type: 'response.created', response: { id: responseId, status: 'in_progress' } } },
    {
      delayMs: callAtMs,
      message: {
        type: 'response.function_call_arguments.done',
        response_id: responseId,
        item_id: item.id,
        output_index: 0,
        call_id: item.call_id,
        name: item.name,
        arguments: item.arguments,
      },
    },
    { delayMs: callAtMs + 5, message: { type: 'response.output_item.done', response_id: responseId, output_index: 0, item } },
    { delayMs: callAtMs + 20, message: { type: 'response.done', response: { id: responseId, status: 'completed', output: [item], usage } } },
  ];
  return { entries, callAtMs };
}

export function createRealtimeMockScript({ dialogue, typedReply, toolScene, voice = null }) {
  let responseCount = 0;
  let typedItemCount = 0;
  let toolAnswer = null;
  let resumeAtMs = null;
  let transcriptionModel = null;
  const currentTranscriptionModel = () => transcriptionModel;

  function nextResponseIds() {
    responseCount += 1;
    return { responseId: `resp_mock_${responseCount}`, itemId: `item_bot_${responseCount}` };
  }

  function dialogueEntries(startMs = FIRST_TURN_AT_MS) {
    const entries = [];
    let cursorMs = startMs;
    dialogue.forEach((turn, index) => {
      const user = userTurnEntries({ text: turn.user, startMs: cursorMs, itemId: `item_user_${index + 1}`, currentTranscriptionModel });
      const cutAfterWords = turn.bargeIn ? cutWordCount(turn.bot) : null;
      const bot = responseEntries({
        text: turn.bot,
        voice,
        startMs: user.stopMs,
        latencyMs: latencyForTurn(index),
        inputTokens: user.inputTokens,
        cutAfterWords,
        ...nextResponseIds(),
      });
      entries.push(...turnEntries({ kept: user.entries, answer: bot.entries, cutEntries: bot.cutEntries }));
      cursorMs = turn.bargeIn ? bot.endMs : bot.endMs + MOCK_TURN_GAP_MS;
    });
    return entries;
  }

  function toolSceneEntries() {
    const user = userTurnEntries({ text: toolScene.user, startMs: FIRST_TURN_AT_MS, itemId: 'item_user_tool', currentTranscriptionModel });
    const call = callEntries({ toolScene, startMs: user.stopMs, responseId: nextResponseIds().responseId, inputTokens: user.inputTokens });
    resumeAtMs = call.callAtMs;
    return [...turnEntries({ kept: user.entries }), ...turnEntries({ kept: call.entries })];
  }

  function toolReplyEntries() {
    const startMs = resumeAtMs;
    const text = toolAnswer.isError ? toolScene.failedBot : toolScene.bot;
    const bot = responseEntries({ text, voice, startMs, latencyMs: latencyForTurn(0), inputTokens: 0, ...nextResponseIds() });
    toolAnswer = null;
    resumeAtMs = null;
    const spokenResult = turnEntries({ answer: bot.entries, cutEntries: bot.cutEntries });
    return startingAt([...spokenResult, ...dialogueEntries(bot.endMs + MOCK_TURN_GAP_MS)], startMs);
  }

  function opening(request) {
    const session = request.body.session;
    transcriptionModel = session.audio.input.transcription.model;
    const hasToolScene = session.tools?.some((tool) => tool.name === toolScene.tool);
    return [
      { delayMs: 380, message: { type: 'session.created', session } },
      { delayMs: 420, message: { type: 'session.updated', session } },
      ...(hasToolScene ? toolSceneEntries() : dialogueEntries()),
    ];
  }

  function reply(message) {
    if (message.type === 'session.update') {
      transcriptionModel = message.session.audio?.input?.transcription?.model ?? transcriptionModel;
      return [{ delayMs: 60, message: { type: 'session.updated', session: message.session } }];
    }
    if (message.type === 'conversation.item.truncate') {
      return [
        { delayMs: 40, message: { type: 'conversation.item.truncated', item_id: message.item_id, content_index: 0, audio_end_ms: message.audio_end_ms } },
      ];
    }
    if (message.type === 'conversation.item.create' && message.item.type === 'function_call_output') {
      toolAnswer = { isError: message.item.output.startsWith('{"error":') };
      return [{ delayMs: 30, message: { type: 'conversation.item.added', item: { ...message.item, id: 'item_output_1' } } }];
    }
    if (message.type === 'conversation.item.create') {
      typedItemCount += 1;
      return [{ delayMs: 30, message: { type: 'conversation.item.added', item: { ...message.item, id: `item_typed_${typedItemCount}` } } }];
    }
    if (message.type === 'response.create' && toolAnswer) return toolReplyEntries();
    if (message.type === 'response.create') {
      const bot = responseEntries({ text: typedReply, voice, startMs: 0, latencyMs: latencyForTurn(responseCount), inputTokens: 0, ...nextResponseIds() });
      return turnEntries({ answer: bot.entries, cutEntries: bot.cutEntries });
    }
    return [];
  }

  return { opening, reply, cancelsAnswer: (message) => message.type === 'response.cancel' };
}
