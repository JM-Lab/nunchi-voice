import { MOCK_TURN_GAP_MS, cutWordCount, latencyForTurn, speakingMs, spokenWords, startingAt, turnEntries } from './timeline.js';
import { OUTPUT_SAMPLE_RATE } from '../../data/engines.js';

const SETUP_COMPLETE_AT_MS = 480;
const FIRST_TURN_AT_MS = 1400;
const VOICE_ACTIVITY_DELAY_MS = 200;
const SERVER_SILENCE_MS = 800;
const TOOL_CALL_AFTER_MS = 420;
const CUT_AFTER_MS = 80;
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
      promptTokensDetails: [
        { modality: 'AUDIO', tokenCount: inputAudio },
        { modality: 'TEXT', tokenCount: systemTokens },
      ],
      responseTokensDetails: [{ modality: 'AUDIO', tokenCount: outputAudio }],
    },
  };
}

function cutEntriesAt(cutMs) {
  return [
    { delayMs: cutMs, message: { serverContent: { interrupted: true } } },
    { delayMs: cutMs + 10, message: { serverContent: { turnComplete: true } } },
  ];
}

const CUT_BY_TEXT = cutEntriesAt(CUT_AFTER_MS);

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

function callEntries(toolScene, startMs) {
  const callAtMs = startMs + TOOL_CALL_AFTER_MS;
  const functionCalls = [{ id: 'function-call-mock-1', name: toolScene.tool, args: toolScene.args }];
  const entries = [
    { delayMs: callAtMs, message: { toolCall: { functionCalls } } },
    { delayMs: callAtMs + 20, message: { serverContent: { turnComplete: true } } },
  ];
  return { entries, callAtMs };
}

export function createGeminiMockScript({ dialogue, typedReply, toolScene, voice = null }) {
  let typedCount = 0;
  let resumeAtMs = null;

  function dialogueEntries(startMs = FIRST_TURN_AT_MS) {
    const entries = [];
    let cursorMs = startMs;
    dialogue.forEach((turn, index) => {
      const input = inputEntries(turn.user, cursorMs);
      const latencyMs = latencyForTurn(index);
      if (!turn.bargeIn) {
        const reply = replyEntries(turn.bot, voice, input.stopMs, latencyMs, input.durationMs);
        entries.push(...turnEntries({ kept: input.entries, answer: reply.entries, cutEntries: CUT_BY_TEXT }));
        cursorMs = reply.endMs + MOCK_TURN_GAP_MS;
        return;
      }
      const outputStartMs = input.stopMs + latencyMs;
      const output = outputEntries(turn.bot, voice, outputStartMs, cutWordCount(turn.bot));
      const cutMs = outputStartMs + output.durationMs;
      const answer = [
        ...output.entries,
        ...cutEntriesAt(cutMs + 10),
        { delayMs: cutMs + 30, message: usageMessage(input.durationMs, cutMs - outputStartMs, 40) },
      ];
      entries.push(...turnEntries({ kept: input.entries, answer, cutEntries: CUT_BY_TEXT }));
      cursorMs = cutMs - VOICE_ACTIVITY_DELAY_MS;
    });
    return entries;
  }

  function toolSceneEntries() {
    const input = inputEntries(toolScene.user, FIRST_TURN_AT_MS);
    const call = callEntries(toolScene, input.stopMs + VOICE_ACTIVITY_DELAY_MS);
    resumeAtMs = call.callAtMs;
    return [...turnEntries({ kept: input.entries }), ...turnEntries({ kept: call.entries })];
  }

  function toolReplyEntries({ response }) {
    const startMs = resumeAtMs;
    const answer = replyEntries('error' in response ? toolScene.failedBot : toolScene.bot, voice, startMs, latencyForTurn(0), 0);
    resumeAtMs = null;
    const spokenResult = turnEntries({ answer: answer.entries, cutEntries: CUT_BY_TEXT });
    return startingAt([...spokenResult, ...dialogueEntries(answer.endMs + MOCK_TURN_GAP_MS)], startMs);
  }

  function opening(request) {
    const declared = request.setup.tools?.flatMap((toolGroup) => toolGroup.functionDeclarations) ?? [];
    const hasToolScene = declared.some((tool) => tool.name === toolScene.tool);
    return [{ delayMs: SETUP_COMPLETE_AT_MS, message: { setupComplete: {} } }, ...(hasToolScene ? toolSceneEntries() : dialogueEntries())];
  }

  function reply(message) {
    if (message.toolResponse && resumeAtMs !== null) return toolReplyEntries(message.toolResponse.functionResponses[0]);
    if (typeof message.realtimeInput?.text !== 'string') return [];
    typedCount += 1;
    return turnEntries({ answer: replyEntries(typedReply, voice, 0, latencyForTurn(typedCount), 0).entries, cutEntries: CUT_BY_TEXT });
  }

  return { opening, reply };
}
