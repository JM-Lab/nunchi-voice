import {
  MOCK_TURN_GAP_MS, cutWordCount, groupPieces, latencyForTurn, speakingMs, spokenWords, wordPieces,
} from './timeline.js';

const FIRST_TURN_AT_MS = 1400;

function userTurnEntries(text, startMs, itemId) {
  const pieces = groupPieces(wordPieces(text), 2);
  const durationMs = speakingMs(text);
  const stopMs = startMs + durationMs;
  const entries = [{ delayMs: startMs, message: { type: 'input_audio_buffer.speech_started', item_id: itemId, audio_start_ms: startMs } }];
  pieces.forEach((piece, index) => {
    const delayMs = startMs + Math.round(((index + 1) * durationMs) / pieces.length);
    entries.push({ delayMs, message: { type: 'conversation.item.input_audio_transcription.delta', item_id: itemId, content_index: 0, delta: piece } });
  });
  entries.push(
    { delayMs: stopMs, message: { type: 'input_audio_buffer.speech_stopped', item_id: itemId, audio_end_ms: stopMs } },
    { delayMs: stopMs + 20, message: { type: 'input_audio_buffer.committed', item_id: itemId } },
    { delayMs: stopMs + 260, message: { type: 'conversation.item.input_audio_transcription.completed', item_id: itemId, content_index: 0, transcript: text } },
  );
  return { entries, stopMs, inputTokens: Math.round(durationMs / 100) };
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
  if (cutAfterWords !== null) {
    const cancelled = { id: responseId, status: 'cancelled', status_details: { type: 'cancelled', reason: 'turn_detected' }, usage };
    entries.push({ delayMs: endMs + 150, message: { type: 'response.done', response: cancelled } });
    return { entries, endMs };
  }
  entries.push(
    { delayMs: endMs, message: { type: 'response.output_audio.done', ...ids } },
    { delayMs: endMs + 10, message: { type: 'response.output_audio_transcript.done', ...ids, transcript: text } },
    { delayMs: endMs + 30, message: { type: 'response.done', response: { id: responseId, status: 'completed', usage } } },
  );
  return { entries, endMs };
}

export function createRealtimeMockScript({ dialogue, typedReply, voice = null }) {
  let responseCount = 0;
  let typedItemCount = 0;

  function nextResponseIds() {
    responseCount += 1;
    return { responseId: `resp_mock_${responseCount}`, itemId: `item_bot_${responseCount}` };
  }

  function dialogueEntries() {
    const entries = [];
    let cursorMs = FIRST_TURN_AT_MS;
    dialogue.forEach((turn, index) => {
      const user = userTurnEntries(turn.user, cursorMs, `item_user_${index + 1}`);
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
      entries.push(...user.entries, ...bot.entries);
      cursorMs = turn.bargeIn ? bot.endMs : bot.endMs + MOCK_TURN_GAP_MS;
    });
    return entries;
  }

  function opening(request) {
    const session = request.body.session;
    return [
      { delayMs: 380, message: { type: 'session.created', session } },
      { delayMs: 420, message: { type: 'session.updated', session } },
      ...dialogueEntries(),
    ];
  }

  function reply(message) {
    if (message.type === 'session.update') return [{ delayMs: 60, message: { type: 'session.updated', session: message.session } }];
    if (message.type === 'conversation.item.truncate') {
      return [{ delayMs: 40, message: { type: 'conversation.item.truncated', item_id: message.item_id, content_index: 0, audio_end_ms: message.audio_end_ms } }];
    }
    if (message.type === 'conversation.item.create') {
      typedItemCount += 1;
      return [{ delayMs: 30, message: { type: 'conversation.item.added', item: { ...message.item, id: `item_typed_${typedItemCount}` } } }];
    }
    if (message.type === 'response.create') {
      return responseEntries({ text: typedReply, voice, startMs: 0, latencyMs: latencyForTurn(responseCount), inputTokens: 0, ...nextResponseIds() }).entries;
    }
    return [];
  }

  return { opening, reply };
}
