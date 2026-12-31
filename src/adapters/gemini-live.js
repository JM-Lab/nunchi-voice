import { GEMINI_LIVE_DATA, LANGUAGE_CODES } from '../data/engines.js';
import { createGeminiMockScript } from './mock/gemini-script.js';
import {
  addBotText,
  addUserText,
  closeBotTurn,
  createTurns,
  cutBotTurn,
  finalizeUserTurn,
  noteTypedText,
  openBotTurn,
  openUserTurn,
  stopUserTurn,
  userIsSpeaking,
  userTurnIsOpen,
  wasTypedOver,
} from './turns.js';

const SENSITIVITY_OPTIONS = ['default', 'high', 'low'];
const AUDIO_MIME_PREFIX = 'audio/pcm';

const FIELDS = [
  { key: 'model', group: 'model', type: 'combo', options: GEMINI_LIVE_DATA.models, default: GEMINI_LIVE_DATA.models[0], hidden: true, liveUpdate: false },
  { key: 'voice', group: 'voice', type: 'combo', options: GEMINI_LIVE_DATA.voices, default: 'Kore', liveUpdate: false },
  { key: 'instructions', group: 'prompt', type: 'textarea', default: '', liveUpdate: false },
  { key: 'language', group: 'language', type: 'combo', options: LANGUAGE_CODES, default: '', helpKey: 'help.geminiLanguage', liveUpdate: false },
  { key: 'startSensitivity', group: 'turn', type: 'select', options: SENSITIVITY_OPTIONS, default: 'default', liveUpdate: false },
  { key: 'endSensitivity', group: 'turn', type: 'select', options: SENSITIVITY_OPTIONS, default: 'default', liveUpdate: false },
  { key: 'prefixPaddingMs', group: 'turn', type: 'number', min: 0, max: 2000, step: 10, default: null, optional: true, liveUpdate: false },
  {
    key: 'silenceDurationMs',
    group: 'turn',
    type: 'number',
    min: 100,
    max: 3000,
    step: 50,
    default: null,
    optional: true,
    helpKey: 'help.geminiSilence',
    liveUpdate: false,
  },
  { key: 'activityHandling', group: 'turn', type: 'select', options: ['interrupts', 'no_interruption'], default: 'interrupts', liveUpdate: false },
  {
    key: 'thinkingLevel',
    group: 'output',
    type: 'select',
    options: ['default', 'low', 'medium', 'high'],
    default: 'default',
    liveUpdate: false,
    showWhen: { key: 'model', values: GEMINI_LIVE_DATA.thinkingModels },
  },
  { key: 'inputTranscription', group: 'transcription', type: 'boolean', default: true, liveUpdate: false },
  { key: 'outputTranscription', group: 'transcription', type: 'boolean', default: true, liveUpdate: false },
  { key: 'contextCompression', group: 'session', type: 'boolean', default: true, liveUpdate: false },
];

function sensitivityValue(prefix, option) {
  return option === 'default' ? null : `${prefix}_SENSITIVITY_${option.toUpperCase()}`;
}

function withoutEmpty(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== null && value !== undefined));
}

function activityDetectionConfig(settings) {
  return withoutEmpty({
    startOfSpeechSensitivity: sensitivityValue('START', settings.startSensitivity),
    endOfSpeechSensitivity: sensitivityValue('END', settings.endSensitivity),
    prefixPaddingMs: settings.prefixPaddingMs,
    silenceDurationMs: settings.silenceDurationMs,
  });
}

function thinkingLevelFor({ model, thinkingLevel }) {
  if (!GEMINI_LIVE_DATA.thinkingModels.includes(model)) return null;
  return thinkingLevel === 'default' ? GEMINI_LIVE_DATA.requiredThinkingLevels[model] : thinkingLevel;
}

function generationConfig(settings) {
  const config = {
    responseModalities: ['AUDIO'],
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: settings.voice } } },
  };
  const language = settings.language.trim();
  if (language) config.speechConfig.languageCode = language;
  const thinkingLevel = thinkingLevelFor(settings);
  if (thinkingLevel) config.thinkingConfig = { thinkingLevel };
  return config;
}

function functionDeclarations(tools) {
  return tools.map(({ name, description, inputSchema }) => ({ name, description, parametersJsonSchema: inputSchema }));
}

export function buildGeminiSetup(settings, tools = []) {
  const setup = { model: `models/${settings.model}`, generationConfig: generationConfig(settings) };
  const instructions = settings.instructions.trim();
  if (instructions) setup.systemInstruction = { parts: [{ text: instructions }] };
  setup.realtimeInputConfig = {
    automaticActivityDetection: activityDetectionConfig(settings),
    activityHandling: settings.activityHandling === 'no_interruption' ? 'NO_INTERRUPTION' : 'START_OF_ACTIVITY_INTERRUPTS',
  };
  if (settings.inputTranscription) setup.inputAudioTranscription = {};
  if (settings.outputTranscription) setup.outputAudioTranscription = {};
  if (settings.contextCompression) setup.contextWindowCompression = { slidingWindow: {} };
  setup.sessionResumption = {};
  if (tools.length) setup.tools = [{ functionDeclarations: functionDeclarations(tools) }];
  return setup;
}

function openRequest(settings, { tools } = {}) {
  return { setup: buildGeminiSetup(settings, tools) };
}

function textMessages(text, state) {
  noteTypedText(state);
  return [{ realtimeInput: { text } }];
}

function answeredToolCallMessages(state) {
  const answered = state.toolCallGroups.filter((group) => group.openCallIds.size === 0);
  state.toolCallGroups = state.toolCallGroups.filter((group) => group.openCallIds.size > 0);
  return answered.filter((group) => group.functionResponses.length).map(({ functionResponses }) => ({ toolResponse: { functionResponses } }));
}

function toolAnswerMessages({ callId, name, output, isError }, state) {
  const response = isError ? { error: output } : { result: output ?? null };
  const group = state.toolCallGroups.find(({ openCallIds }) => openCallIds.delete(callId));
  group?.functionResponses.push({ id: callId, name, response });
  return answeredToolCallMessages(state);
}

function replyMessages(message, state) {
  return message.toolCallCancellation ? answeredToolCallMessages(state) : [];
}

function toolCallEvents({ functionCalls = [] }, state) {
  state.toolCallGroups.push({ openCallIds: new Set(functionCalls.map(({ id }) => id)), functionResponses: [] });
  return functionCalls.map(({ id, name, args }) => ({ type: 'tool.call', callId: id, name, args: args ?? {}, origin: 'model' }));
}

function toolCancelEvents({ ids = [] }, state) {
  for (const { openCallIds } of state.toolCallGroups) ids.forEach((callId) => openCallIds.delete(callId));
  return ids.length ? [{ type: 'tool.cancel', callIds: ids }] : [];
}

function createState() {
  return { ...createTurns(), micStreamStartedAt: null, working: false, toolCallGroups: [] };
}

function bargeIn(state, at) {
  const events = [...finalizeUserTurn(state), ...openUserTurn(state, { inferred: true, at })];
  return [...events, ...cutBotTurn(state)];
}

function inputTranscriptEvents(text, state, at) {
  const events = [];
  if (!userTurnIsOpen(state)) events.push(...openUserTurn(state, { inferred: true, at, announce: !state.bot }));
  events.push(...addUserText(state, text, at));
  return events;
}

function outputTranscriptEvents(text, state, at) {
  return [...openBotTurn(state), ...addBotText(state, text, at)];
}

function audioParts(serverContent) {
  return (serverContent?.modelTurn?.parts ?? []).filter((part) => part.inlineData?.mimeType?.startsWith(AUDIO_MIME_PREFIX));
}

function workEvents(interactionStatus, state) {
  if (interactionStatus === 'IN_PROGRESS' && !state.working) {
    state.working = true;
    return [{ type: 'work.start' }];
  }
  if (interactionStatus === 'IDLE' && state.working) {
    state.working = false;
    return [{ type: 'work.end' }];
  }
  return [];
}

function interruptedEvents(state, at) {
  return userIsSpeaking(state) || wasTypedOver(state) ? cutBotTurn(state) : bargeIn(state, at);
}

function serverContentEvents(serverContent, state, at) {
  const events = [];
  if (serverContent.interrupted) events.push(...interruptedEvents(state, at));
  if (serverContent.inputTranscription?.text) events.push(...inputTranscriptEvents(serverContent.inputTranscription.text, state, at));
  if (audioParts(serverContent).length) events.push(...openBotTurn(state));
  if (serverContent.outputTranscription?.text) events.push(...outputTranscriptEvents(serverContent.outputTranscription.text, state, at));
  if (serverContent.turnComplete) events.push(...closeBotTurn(state), ...(state.user?.stopped ? finalizeUserTurn(state) : []));
  events.push(...workEvents(serverContent.interactionStatus, state));
  return events;
}

function offsetMs(duration) {
  const seconds = Number.parseFloat(duration);
  return Number.isFinite(seconds) ? seconds * 1000 : null;
}

function voiceActivityEvents(voiceActivity, state, at) {
  const audioOffsetMs = offsetMs(voiceActivity.audioOffset);
  if (voiceActivity.type === 'ACTIVITY_START') {
    if (userIsSpeaking(state)) return [];
    const events = [...finalizeUserTurn(state), ...openUserTurn(state, { inferred: false, at })];
    state.user.streamOriginAt = audioOffsetMs === null ? null : at - audioOffsetMs;
    return events;
  }
  if (voiceActivity.type === 'ACTIVITY_END') {
    const originAt = state.micStreamStartedAt ?? state.user?.streamOriginAt ?? null;
    const heardEndAt = originAt === null || audioOffsetMs === null ? at : Math.min(at, originAt + audioOffsetMs);
    return stopUserTurn(state, { inferred: false, at: heardEndAt });
  }
  return [];
}

function noteMicrophoneStart(state, startedAt) {
  if (state.micStreamStartedAt === null) state.micStreamStartedAt = startedAt;
}

function tokensByModality(details) {
  const counts = { audio: 0, text: 0 };
  for (const detail of details ?? []) {
    const modality = String(detail.modality ?? '').toLowerCase();
    if (modality === 'audio') counts.audio += detail.tokenCount ?? 0;
    else counts.text += detail.tokenCount ?? 0;
  }
  return counts;
}

function tokensOutside(counts, total) {
  return Math.max(0, (total ?? 0) - counts.audio - counts.text);
}

function usageEvents(usageMetadata) {
  const input = tokensByModality(usageMetadata.promptTokensDetails);
  const cached = tokensByModality(usageMetadata.cacheTokensDetails);
  const output = tokensByModality(usageMetadata.responseTokensDetails);
  return [
    {
      type: 'usage',
      usage: {
        inputAudioTokens: input.audio,
        inputTextTokens: input.text,
        inputOtherTokens: tokensOutside(input, usageMetadata.promptTokenCount) + (usageMetadata.toolUsePromptTokenCount ?? 0),
        cachedAudioTokens: cached.audio,
        cachedTextTokens: cached.text,
        outputAudioTokens: output.audio,
        outputTextTokens: output.text + (usageMetadata.thoughtsTokenCount ?? 0),
        outputOtherTokens: tokensOutside(output, usageMetadata.responseTokenCount),
      },
    },
  ];
}

function closeInterruptedWork(state) {
  return [...closeBotTurn(state), ...workEvents('IDLE', state)];
}

function normalize(message, state, at) {
  const events = [];
  if (message.setupComplete) events.push(...closeInterruptedWork(state), { type: 'state', state: 'connected' }, { type: 'state', state: 'ready' });
  if (message.voiceActivity) events.push(...voiceActivityEvents(message.voiceActivity, state, at));
  if (message.serverContent) events.push(...serverContentEvents(message.serverContent, state, at));
  if (message.toolCall) events.push(...toolCallEvents(message.toolCall, state));
  if (message.toolCallCancellation) events.push(...toolCancelEvents(message.toolCallCancellation, state));
  if (message.usageMetadata) events.push(...usageEvents(message.usageMetadata));
  if (message.error) events.push({ type: 'error', message: message.error.message || 'error.unknown' });
  return events;
}

function audioChunk(message) {
  const chunks = audioParts(message.serverContent).map((part) => part.inlineData.data);
  return chunks.length ? chunks : null;
}

export const geminiLiveAdapter = {
  id: 'gemini-live',
  platformId: 'google',
  labelKey: 'engine.geminiLive',
  liveTransport: 'gemini-websocket',
  credentialKinds: ['token', 'apiKey'],
  capabilities: { textInput: true, liveSettings: false },
  fields: FIELDS,
  openRequest,
  updateMessages: () => [],
  textMessages,
  interruptMessages: () => [],
  toolSupport: () => ({ calls: true, chooser: 'voice' }),
  toolAnswerMessages,
  replyMessages,
  createState,
  normalize,
  noteMicrophoneStart,
  audioChunk,
  createMockScript: createGeminiMockScript,
};
