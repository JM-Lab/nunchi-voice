import {
  MOCK_TURN_GAP_MS, cutWordCount, latencyForTurn, speakingMs, spokenWords,
} from './timeline.js';
import { OUTPUT_SAMPLE_RATE } from '../../data/engines.js';

const SETUP_COMPLETE_AT_MS = 480;
const FIRST_TURN_AT_MS = 1400;
const VOICE_ACTIVITY_DELAY_MS = 200;
const SERVER_SILENCE_MS = 800;
const AUDIO_MIME_TYPE = `audio/pcm;rate=${OUTPUT_SAMPLE_RATE}`;
const INPUT_AUDIO_TOKENS_PER_SECOND = 28;
const OUTPUT_AUDIO_TOKENS_PER_SECOND = 25;

function audioOffset(atMs) {
  return `${((atMs - SETUP_COMPLETE_AT_MS) / 1000).toFixed(3)}s`;
}

function inputEntries(text, startMs) {
  const durationMs = speakingMs(text);
  const heardEndMs = startMs + durationMs + SERVER_SILENCE_MS;
  const entries = [
    { delayMs: startMs + VOICE_ACTIVITY_DELAY_MS, message: { voiceActivity: { type: 'ACTIVITY_START', audioOffset: audioOffset(startMs) } } },
    { delayMs: heardEndMs + VOICE_ACTIVITY_DELAY_MS, message: { serverContent: { inputTranscription: { text } } } },
    { delayMs: heardEndMs + VOICE_ACTIVITY_DELAY_MS, message: { voiceActivity: { type: 'ACTIVITY_END', audioOffset: audioOffset(heardEndMs) } } },
  ];
  return { entries, stopMs: heardEndMs, durationMs };
}

function outputEntries(text, voice, startMs, spokenCount) {
  const spoken = spokenWords(text, voice, spokenCount);
  const entries = [];
  for (const word of spoken.words) {
    const delayMs = startMs + word.offsetMs;
    entries.push(
      { delayMs, message: { serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: AUDIO_MIME_TYPE, data: word.audio } }] } } } },
      { delayMs: delayMs + 5, message: { serverContent: { outputTranscription: { text: word.piece } } } },
    );
  }
  return { entries, durationMs: spoken.durationMs };
}

function usageMessage(inputMs, outputMs, systemTokens) {
  const inputAudio = Math.round((inputMs / 1000) * INPUT_AUDIO_TOKENS_PER_SECOND);
  const outputAudio = Math.round((outputMs / 1000) * OUTPUT_AUDIO_TOKENS_PER_SECOND);
  return {
    usageMetadata: {
      promptTokenCount: inputAudio + systemTokens,
      responseTokenCount: outputAudio,
      totalTokenCount: inputAudio + systemTokens + outputAudio,
      promptTokensDetails: [{ modality: 'AUDIO', tokenCount: inputAudio }, { modality: 'TEXT', tokenCount: systemTokens }],
      responseTokensDetails: [{ modality: 'AUDIO', tokenCount: outputAudio }],
    },
  };
}

function replyEntries(text, voice, startMs, latencyMs, inputMs) {
  const outputStartMs = startMs + latencyMs;
  const output = outputEntries(text, voice, outputStartMs, Infinity);
  const outputEndMs = outputStartMs + output.durationMs;
  return {
    entries: [
      ...output.entries,
      { delayMs: outputEndMs, message: { serverContent: { generationComplete: true } } },
      { delayMs: outputEndMs + 10, message: { serverContent: { turnComplete: true } } },
      { delayMs: outputEndMs + 20, message: usageMessage(inputMs, output.durationMs, 40) },
    ],
    endMs: outputEndMs,
  };
}

export function createGeminiMockScript({ dialogue, typedReply, voice = null }) {
  let typedCount = 0;

  function dialogueEntries() {
    const entries = [];
    let cursorMs = FIRST_TURN_AT_MS;
    dialogue.forEach((turn, index) => {
      const input = inputEntries(turn.user, cursorMs);
      const latencyMs = latencyForTurn(index);
      entries.push(...input.entries);
      if (!turn.bargeIn) {
        const reply = replyEntries(turn.bot, voice, input.stopMs, latencyMs, input.durationMs);
        entries.push(...reply.entries);
        cursorMs = reply.endMs + MOCK_TURN_GAP_MS;
        return;
      }
      const outputStartMs = input.stopMs + latencyMs;
      const output = outputEntries(turn.bot, voice, outputStartMs, cutWordCount(turn.bot));
      const cutMs = outputStartMs + output.durationMs;
      entries.push(
        ...output.entries,
        { delayMs: cutMs + 10, message: { serverContent: { interrupted: true } } },
        { delayMs: cutMs + 20, message: { serverContent: { turnComplete: true } } },
        { delayMs: cutMs + 30, message: usageMessage(input.durationMs, cutMs - outputStartMs, 40) },
      );
      cursorMs = cutMs - VOICE_ACTIVITY_DELAY_MS;
    });
    return entries;
  }

  function opening() {
    return [{ delayMs: SETUP_COMPLETE_AT_MS, message: { setupComplete: {} } }, ...dialogueEntries()];
  }

  function reply(message) {
    if (typeof message.realtimeInput?.text !== 'string') return [];
    typedCount += 1;
    return replyEntries(typedReply, voice, 0, latencyForTurn(typedCount), 0).entries;
  }

  return { opening, reply };
}
