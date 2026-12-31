import { LANGUAGE_CODES, OPENAI_REALTIME_DATA } from '../data/engines.js';
import { createRealtimeMockScript } from './mock/realtime-script.js';
import {
  askForTextResponse,
  createToolReplies,
  functionCallEvent,
  functionCallOutput,
  functionTools,
  holdForSpeech,
  noteResponseEnd,
  noteResponseStart,
  noteToolAnswer,
  noteToolCall,
  takeContinuation,
} from './tool-replies.js';

const VAD_TYPES = ['server_vad', 'semantic_vad'];
const CALLS_PATH = '/v1/realtime/calls';
const UNLIMITED_OUTPUT_TOKENS = 'inf';
const NOTHING_TO_CANCEL = 'response_cancel_not_active';

const FIELDS = [
  {
    key: 'model',
    group: 'model',
    type: 'combo',
    options: OPENAI_REALTIME_DATA.models,
    default: OPENAI_REALTIME_DATA.models[0],
    hidden: true,
    liveUpdate: false,
  },
  { key: 'voice', group: 'voice', type: 'combo', options: OPENAI_REALTIME_DATA.voices, default: 'marin', liveUpdate: false },
  { key: 'instructions', group: 'prompt', type: 'textarea', default: '', liveUpdate: true },
  { key: 'outputModality', group: 'output', type: 'select', options: ['audio', 'text'], default: 'audio', liveUpdate: true },
  { key: 'turnDetection', group: 'turn', type: 'select', options: ['server_vad', 'semantic_vad', 'none'], default: 'server_vad', liveUpdate: true },
  {
    key: 'vadThreshold',
    group: 'turn',
    type: 'range',
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    liveUpdate: true,
    showWhen: { key: 'turnDetection', values: ['server_vad'] },
  },
  {
    key: 'prefixPaddingMs',
    group: 'turn',
    type: 'number',
    min: 0,
    max: 2000,
    step: 50,
    default: 300,
    liveUpdate: true,
    showWhen: { key: 'turnDetection', values: ['server_vad'] },
  },
  {
    key: 'silenceDurationMs',
    group: 'turn',
    type: 'number',
    min: 100,
    max: 3000,
    step: 50,
    default: 500,
    liveUpdate: true,
    showWhen: { key: 'turnDetection', values: ['server_vad'] },
  },
  {
    key: 'idleTimeoutMs',
    group: 'turn',
    type: 'number',
    min: 5000,
    max: 30000,
    step: 1000,
    default: null,
    optional: true,
    liveUpdate: true,
    showWhen: { key: 'turnDetection', values: ['server_vad'] },
  },
  {
    key: 'eagerness',
    group: 'turn',
    type: 'select',
    options: ['auto', 'low', 'medium', 'high'],
    default: 'auto',
    liveUpdate: true,
    showWhen: { key: 'turnDetection', values: ['semantic_vad'] },
  },
  { key: 'createResponse', group: 'turn', type: 'boolean', default: true, liveUpdate: true, showWhen: { key: 'turnDetection', values: VAD_TYPES } },
  { key: 'interruptResponse', group: 'turn', type: 'boolean', default: true, liveUpdate: true, showWhen: { key: 'turnDetection', values: VAD_TYPES } },
  { key: 'noiseReduction', group: 'audio', type: 'select', options: ['off', 'near_field', 'far_field'], default: 'off', liveUpdate: true },
  {
    key: 'transcriptionModel',
    group: 'transcription',
    type: 'combo',
    options: OPENAI_REALTIME_DATA.transcriptionModels,
    default: OPENAI_REALTIME_DATA.transcriptionModels[0],
    liveUpdate: true,
  },
  { key: 'language', group: 'language', type: 'combo', options: LANGUAGE_CODES, default: '', helpKey: 'help.realtimeLanguage', liveUpdate: true },
  { key: 'outputSpeed', group: 'output', type: 'range', min: 0.25, max: 1.5, step: 0.05, default: 1, liveUpdate: true },
  { key: 'reasoningEffort', group: 'output', type: 'select', options: ['minimal', 'low', 'medium', 'high', 'xhigh'], default: 'low', liveUpdate: true },
  { key: 'maxOutputTokens', group: 'output', type: 'number', min: 1, max: 4096, step: 1, default: null, optional: true, liveUpdate: true },
];

function turnDetectionConfig(settings) {
  if (settings.turnDetection === 'none') return null;
  const shared = { create_response: settings.createResponse, interrupt_response: settings.interruptResponse };
  if (settings.turnDetection === 'semantic_vad') return { type: 'semantic_vad', eagerness: settings.eagerness, ...shared };
  const idleTimeout = settings.idleTimeoutMs === null ? {} : { idle_timeout_ms: settings.idleTimeoutMs };
  return {
    type: 'server_vad',
    threshold: settings.vadThreshold,
    prefix_padding_ms: settings.prefixPaddingMs,
    silence_duration_ms: settings.silenceDurationMs,
    ...shared,
    ...idleTimeout,
  };
}

function transcriptionConfig(settings) {
  const model = settings.transcriptionModel;
  const language = settings.language.trim().split('-')[0].toLowerCase();
  if (!language) return { model };
  return OPENAI_REALTIME_DATA.languageListTranscriptionModels.includes(model) ? { model, languages: [language] } : { model, language };
}

export function buildRealtimeSessionConfig(settings, tools = []) {
  return {
    type: 'realtime',
    model: settings.model,
    instructions: settings.instructions,
    output_modalities: [settings.outputModality],
    audio: {
      input: {
        turn_detection: turnDetectionConfig(settings),
        noise_reduction: settings.noiseReduction === 'off' ? null : { type: settings.noiseReduction },
        transcription: transcriptionConfig(settings),
      },
      output: { voice: settings.voice, speed: settings.outputSpeed },
    },
    reasoning: { effort: settings.reasoningEffort },
    max_output_tokens: settings.maxOutputTokens ?? UNLIMITED_OUTPUT_TOKENS,
    ...(tools.length ? { tools: functionTools(tools), tool_choice: 'auto' } : {}),
  };
}

function openRequest(settings, { tools } = {}) {
  return {
    type: 'http.request',
    method: 'POST',
    path: '/v1/realtime/client_secrets',
    body: { session: buildRealtimeSessionConfig(settings, tools) },
  };
}

function sessionUpdate(session) {
  const { model, ...changeable } = session;
  return { type: 'session.update', session: changeable };
}

function updateMessages(settings) {
  const update = sessionUpdate(buildRealtimeSessionConfig(settings));
  delete update.session.audio.output.voice;
  return [update];
}

async function requestClientSecret({ http, apiKey, request }) {
  const secret = await http.post({
    path: request.path,
    bearer: apiKey,
    contentType: 'application/json',
    body: JSON.stringify(request.body),
    loggedBody: request.body,
  });
  if (typeof secret?.value !== 'string') throw new Error('error.noClientSecret');
  return secret.value;
}

async function exchangeSdp({ http, credential, request, offerSdp, sendLogged }) {
  if (credential.token) sendLogged(sessionUpdate(request.body.session));
  const token = credential.token ?? (await requestClientSecret({ http, apiKey: credential.apiKey, request }));
  const answerSdp = await http.post({ path: CALLS_PATH, bearer: token, contentType: 'application/sdp', body: offerSdp, loggedBody: offerSdp });
  if (typeof answerSdp !== 'string') throw new Error('error.noSdpAnswer');
  return answerSdp;
}

function isSounding(state) {
  return [...state.audioStartedResponses].some((responseId) => !state.endedResponses.has(responseId));
}

function cutAnswerMessages(state) {
  if (state.toolReplies.openResponses.size > 0) return [{ type: 'response.cancel' }, { type: 'output_audio_buffer.clear' }];
  return isSounding(state) ? [{ type: 'output_audio_buffer.clear' }] : [];
}

function textMessages(text, state) {
  const item = { type: 'message', role: 'user', content: [{ type: 'input_text', text }] };
  return [...cutAnswerMessages(state), { type: 'conversation.item.create', item }, ...askForTextResponse(state.toolReplies)];
}

function interruptMessages({ itemId, playedMs }) {
  return [{ type: 'conversation.item.truncate', item_id: itemId, content_index: 0, audio_end_ms: Math.max(0, Math.round(playedMs)) }];
}

function toolAnswerMessages(answer, state) {
  noteToolAnswer(state.toolReplies, answer.callId);
  return [{ type: 'conversation.item.create', item: functionCallOutput(answer) }, ...takeContinuation(state.toolReplies)];
}

function replyMessages(message, state) {
  return message.type === 'response.done' ? takeContinuation(state.toolReplies) : [];
}

function createState() {
  return {
    audioStartedResponses: new Set(),
    endedResponses: new Set(),
    chunkedResponses: new Set(),
    clearedResponses: new Set(),
    toolReplies: createToolReplies(),
  };
}

function usageFromResponse(response) {
  const input = response.usage?.input_token_details ?? {};
  const output = response.usage?.output_token_details ?? {};
  return {
    inputAudioTokens: input.audio_tokens ?? 0,
    inputTextTokens: input.text_tokens ?? 0,
    cachedAudioTokens: input.cached_tokens_details?.audio_tokens ?? 0,
    cachedTextTokens: input.cached_tokens_details?.text_tokens ?? 0,
    outputAudioTokens: output.audio_tokens ?? 0,
    outputTextTokens: output.text_tokens ?? 0,
  };
}

function transcriptionUsageEvents(usage) {
  if (!usage) return [];
  if (usage.type === 'duration') return [{ type: 'usage', part: 'transcription', usage: { seconds: usage.seconds } }];
  const { audio_tokens: inputAudioTokens = 0, text_tokens: inputTextTokens = 0 } = usage.input_token_details ?? {};
  const inputOtherTokens = Math.max(0, (usage.input_tokens ?? 0) - inputAudioTokens - inputTextTokens);
  return [{ type: 'usage', part: 'transcription', usage: { inputAudioTokens, inputTextTokens, inputOtherTokens, outputTextTokens: usage.output_tokens ?? 0 } }];
}

function failureEvents(error) {
  return [{ type: 'error', message: error?.message || 'error.unknown' }];
}

function responseDoneEvents(response, state) {
  const events = [];
  noteResponseEnd(state.toolReplies, response.id);
  if (response.status === 'cancelled') {
    events.push(...audioCutEvents(response.id, state));
    events.push({ type: 'bot.final', turnId: response.id, text: null, cancelled: true });
  }
  if (state.clearedResponses.delete(response.id)) events.push(...audioEndEvents(response.id, state));
  if (response.status === 'failed') events.push(...failureEvents(response.status_details?.error));
  events.push({ type: 'usage', usage: usageFromResponse(response) });
  return events;
}

function audioStartEvents(message, state) {
  if (!message.response_id || state.audioStartedResponses.has(message.response_id) || state.endedResponses.has(message.response_id)) return [];
  state.audioStartedResponses.add(message.response_id);
  return [{ type: 'audio.out.start', turnId: message.response_id, itemId: message.item_id }];
}

function audioChunkEvents(message, state) {
  state.chunkedResponses.add(message.response_id);
  return audioStartEvents(message, state);
}

function audioEndEvents(responseId, state) {
  if (!responseId || state.endedResponses.has(responseId)) return [];
  state.endedResponses.add(responseId);
  return [{ type: 'audio.out.end', turnId: responseId }];
}

function audioCutEvents(responseId, state) {
  const events = audioEndEvents(responseId, state);
  if (!events.length || !state.audioStartedResponses.has(responseId)) return events;
  return [{ type: 'interrupted', turnId: responseId }, ...events];
}

function audioClearedEvents(responseId, state) {
  if (!state.toolReplies.openResponses.has(responseId)) return audioCutEvents(responseId, state);
  state.clearedResponses.add(responseId);
  return [];
}

function audioChunksDoneEvents(message, state) {
  return state.chunkedResponses.has(message.response_id) ? audioEndEvents(message.response_id, state) : [];
}

function speechEvents(type, message, state) {
  holdForSpeech(state.toolReplies, type === 'vad.start');
  return [{ type, turnId: message.item_id }];
}

function responseStartEvents(response, state) {
  noteResponseStart(state.toolReplies, response.id);
  return [];
}

function outputItemEvents({ response_id: responseId, item }, state) {
  if (item?.type !== 'function_call') return [];
  noteToolCall(state.toolReplies, responseId, item.call_id);
  return [functionCallEvent(item, 'model')];
}

function normalize(message, state) {
  switch (message.type) {
    case 'session.created':
      return [
        { type: 'state', state: 'connected' },
        { type: 'state', state: 'ready' },
      ];
    case 'session.updated':
      return [{ type: 'state', state: 'ready' }];
    case 'input_audio_buffer.speech_started':
      return speechEvents('vad.start', message, state);
    case 'input_audio_buffer.speech_stopped':
      return speechEvents('vad.stop', message, state);
    case 'conversation.item.input_audio_transcription.delta':
      return [{ type: 'user.partial', turnId: message.item_id, delta: message.delta }];
    case 'conversation.item.input_audio_transcription.completed':
      return [{ type: 'user.final', turnId: message.item_id, text: message.transcript }, ...transcriptionUsageEvents(message.usage)];
    case 'conversation.item.input_audio_transcription.failed':
      return failureEvents(message.error);
    case 'response.output_audio.delta':
      return audioChunkEvents(message, state);
    case 'output_audio_buffer.started':
      return audioStartEvents(message, state);
    case 'response.output_audio.done':
      return audioChunksDoneEvents(message, state);
    case 'output_audio_buffer.stopped':
      return audioEndEvents(message.response_id, state);
    case 'output_audio_buffer.cleared':
      return audioClearedEvents(message.response_id, state);
    case 'response.output_audio_transcript.delta':
    case 'response.output_text.delta':
      return [{ type: 'bot.partial', turnId: message.response_id, delta: message.delta }];
    case 'response.output_audio_transcript.done':
      return [{ type: 'bot.final', turnId: message.response_id, text: message.transcript }];
    case 'response.output_text.done':
      return [{ type: 'bot.final', turnId: message.response_id, text: message.text }];
    case 'response.created':
      return responseStartEvents(message.response, state);
    case 'response.output_item.done':
      return outputItemEvents(message, state);
    case 'response.done':
      return responseDoneEvents(message.response, state);
    case 'error':
      return message.error?.code === NOTHING_TO_CANCEL ? [] : failureEvents(message.error);
    default:
      return [];
  }
}

function audioChunk(message) {
  return message.type === 'response.output_audio.delta' ? message.delta : null;
}

export const openaiRealtimeAdapter = {
  id: 'openai-realtime',
  platformId: 'openai',
  liveTransport: 'openai-webrtc',
  credentialKinds: ['token', 'exchangeSdp', 'apiKey'],
  labelKey: 'engine.openaiRealtime',
  capabilities: { textInput: true, liveSettings: true },
  fields: FIELDS,
  webrtc: { exchangeSdp, waitForIceGathering: false },
  openRequest,
  updateMessages,
  textMessages,
  interruptMessages,
  toolSupport: () => ({ calls: true, chooser: 'voice' }),
  toolAnswerMessages,
  replyMessages,
  billedModels: (settings) => ({ voice: settings.model, transcription: settings.transcriptionModel }),
  createState,
  normalize,
  audioChunk,
  createMockScript: createRealtimeMockScript,
};
