import {
  MOCK_TURN_GAP_MS, cutWordCount, groupPieces, latencyForTurn, speakingMs, spokenWords, wordPieces,
} from './timeline.js';

const STARTED_AT_MS = 520;
const FIRST_TURN_AT_MS = 1500;
const CONTEXT_RATIO_PER_TURN = 0.04;
const CLOSED_AFTER_MS = 120;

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
      message: { type: 'session.output_transcript.delta', delta: word.piece, start_ms: Math.round(pieceStartMs), end_ms: Math.round(pieceStartMs + word.durationMs) },
      mediaTrackAudio: word.audio,
    };
  });
  return { entries, durationMs: spoken.durationMs };
}

function usageEntry(atMs, turnIndex) {
  return {
    delayMs: atMs,
    message: {
      type: 'session.usage.updated',
      usage: { seconds: Math.round(atMs / 1000) },
      context_window: { usage_ratio: Number(((turnIndex + 1) * CONTEXT_RATIO_PER_TURN).toFixed(2)) },
    },
  };
}

export function createLiveMockScript({ dialogue, typedReply, voice = null }) {
  let typedCount = 0;

  function dialogueEntries() {
    const entries = [];
    let cursorMs = FIRST_TURN_AT_MS;
    dialogue.forEach((turn, index) => {
      const input = inputEntries(turn.user, cursorMs);
      const spokenCount = turn.bargeIn ? cutWordCount(turn.bot) : wordPieces(turn.bot).length;
      const outputStartMs = input.stopMs + latencyForTurn(index);
      const output = outputEntries(turn.bot, voice, outputStartMs, spokenCount);
      const outputEndMs = outputStartMs + output.durationMs;
      entries.push(...input.entries, ...output.entries, usageEntry(outputEndMs + 200, index));
      cursorMs = turn.bargeIn ? outputEndMs : outputEndMs + MOCK_TURN_GAP_MS;
    });
    return entries;
  }

  function opening(request) {
    return [{ delayMs: STARTED_AT_MS, message: { type: 'session.started', session: { id: 'live_mock_1', ...request.body.session } } }, ...dialogueEntries()];
  }

  function typedReplyEntries() {
    typedCount += 1;
    const acknowledged = { delayMs: 30, message: { type: 'session.thinking.appended', event_id: `evt_typed_${typedCount}` } };
    return [acknowledged, ...outputEntries(typedReply, voice, latencyForTurn(typedCount), Infinity).entries];
  }

  function reply(message) {
    if (message.type === 'session.thinking.append') return typedReplyEntries();
    if (message.type === 'session.close') return [{ delayMs: CLOSED_AFTER_MS, message: { type: 'session.closed', reason: 'close_requested' } }];
    return [];
  }

  return { opening, reply };
}
