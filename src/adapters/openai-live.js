import { OPENAI_LIVE_DATA } from '../data/engines.js';
import { pricesWith } from '../lib/prices.js';
import { createLiveMockScript } from './mock/live-script.js';
import {
  createToolReplies,
  functionCallEvent,
  functionCallOutput,
  functionTools,
  isBusy,
  noteResponseEnd,
  noteResponseStart,
  noteToolAnswer,
  noteToolCall,
  takeContinuation,
} from './tool-replies.js';
import {
  addBotText,
  addUserText,
  closeBotTurn,
  createTurns,
  cutBotTurn,
  finalizeUserTurn,
  markUserTurnAnswered,
  noteTypedText,
  openBotTurn,
  openUserTurn,
  resumeUserTurn,
  userTurnIsOpen,
  wasTypedOver,
} from './turns.js';

const TURN_IDLE_CLOSE_MS = 1500;
const PRICE_KEYS = ['activePerMinute', 'minimumBilledSeconds'];
const USAGE_KEYS = ['seconds', 'pausedSeconds', 'contextRatio'];
const DEFAULT_EAGERNESS = 'medium';
const STANDBY_ON = { key: 'standby', values: [true] };
const TOOL_LIST_HEADING = 'Backend tools:';
const MAX_LISTED_DESCRIPTION = 300;
const BACKEND_ENDINGS = ['response.completed', 'response.incomplete', 'response.failed', 'response.cancelled'];
const DISCONNECT_REASONS = { expired: 'expired', content: 'content' };
const NO_BACKEND_REPLY =
  'No tools or backend are connected to this conversation, so the task could not be done. Tell the caller that briefly and carry on talking.';

const FIELDS = [
  { key: 'model', group: 'model', type: 'combo', options: OPENAI_LIVE_DATA.models, default: OPENAI_LIVE_DATA.models[0], hidden: true, liveUpdate: false },
  { key: 'voice', group: 'voice', type: 'combo', options: OPENAI_LIVE_DATA.voices, default: OPENAI_LIVE_DATA.voices[0], liveUpdate: false },
  { key: 'instructions', group: 'prompt', type: 'textarea', default: '', liveUpdate: false },
  { key: 'speechEagerness', group: 'turn', type: 'select', options: ['low', 'medium', 'high'], default: DEFAULT_EAGERNESS, liveUpdate: false },
  { key: 'standby', group: 'turn', type: 'boolean', default: false, liveUpdate: false },
  {
    key: 'wakeVadThreshold',
    group: 'turn',
    type: 'number',
    min: 0,
    max: 1,
    step: 0.05,
    default: null,
    optional: true,
    liveUpdate: false,
    showWhen: STANDBY_ON,
  },
  { key: 'idleTimeoutS', group: 'turn', type: 'number', min: 5, max: 60, step: 1, default: null, optional: true, liveUpdate: false, showWhen: STANDBY_ON },
  { key: 'delegationModel', group: 'delegation', type: 'text', default: '', liveUpdate: false },
];

function standbyConfig(settings) {
  if (!settings.standby) return {};
  const wakePolicy = settings.wakeVadThreshold === null ? { type: 'speech' } : { type: 'speech', vad_threshold: settings.wakeVadThreshold };
  return settings.idleTimeoutS === null ? { wake_policy: wakePolicy } : { wake_policy: wakePolicy, idle_timeout_s: Math.round(settings.idleTimeoutS) };
}

function delegationPolicy(model, tools) {
  const delegate = OPENAI_LIVE_DATA.delegateWords[model] ?? OPENAI_LIVE_DATA.delegateWords.default;
  const toolLines = tools.map(({ name, description }) => `- ${name}: ${description.replace(/\s+/g, ' ').slice(0, MAX_LISTED_DESCRIPTION)}`);
  return [
    'Delegation policy:',
    TOOL_LIST_HEADING,
    ...toolLines,
    '',
    `${delegate} when a request needs one of these tools, before giving an answer that depends on it.`,
    'Do not guess the result while waiting.',
  ].join('\n');
}

function instructionsWithTools({ instructions, model }, tools) {
  if (!tools.length || instructions.includes(TOOL_LIST_HEADING)) return instructions;
  return [instructions.trim(), delegationPolicy(model, tools)].filter(Boolean).join('\n\n');
}

function delegationConfig(settings, tools) {
  const model = settings.delegationModel.trim() || (tools.length ? OPENAI_LIVE_DATA.delegationModel : '');
  if (!model) return {};
  const toolConfig = tools.length ? { tools: functionTools(tools), tool_choice: 'auto' } : {};
  return { delegation: { type: 'responses', responses: { model, ...toolConfig } } };
}

export function buildLiveSessionConfig(settings, tools = []) {
  const config = {
    model: settings.model,
    instructions: instructionsWithTools(settings, tools),
    audio: { output: { voice: settings.voice } },
    ...standbyConfig(settings),
    ...delegationConfig(settings, tools),
  };
  if (settings.speechEagerness !== DEFAULT_EAGERNESS) config.speech_eagerness = settings.speechEagerness;
  return config;
}

function openRequest(settings, { tools } = {}) {
  return { type: 'http.request', method: 'POST', path: '/v1/live/sessions', body: { session: buildLiveSessionConfig(settings, tools) } };
}

async function exchangeSdp({ http, credential, request, offerSdp }) {
  const body = { ...request.body, transport: { type: 'webrtc', sdp: offerSdp } };
  const created = await http.post({
    path: request.path,
    bearer: credential.apiKey,
    contentType: 'application/json',
    body: JSON.stringify(body),
    loggedBody: body,
  });
  if (typeof created?.transport?.sdp !== 'string') throw new Error('error.noSdpAnswer');
  return created.transport.sdp;
}

function textMessages(text, state) {
  noteTypedText(state);
  return [{ type: 'session.thinking.append', delegation_id: null, content: `The caller typed ${JSON.stringify(text)}. Reply aloud now.` }];
}

function farewellMessages() {
  return [{ type: 'session.close' }];
}

function isClientDelegation(message) {
  return message.type === 'session.delegation.created' && message.delegation?.target === 'client';
}

function toolAnswerMessages(answer, state) {
  noteToolAnswer(state.toolReplies, answer.callId);
  return [{ type: 'response.item.create', item: functionCallOutput(answer) }, ...takeContinuation(state.toolReplies)];
}

function replyMessages(message, state) {
  if (message.type === 'response.event') return takeContinuation(state.toolReplies);
  if (!isClientDelegation(message)) return [];
  return [{ type: 'session.commentary.append', delegation_id: message.delegation.id, content: NO_BACKEND_REPLY }];
}

function createState() {
  return { ...createTurns(), standby: false, working: false, backendResponses: new Map(), toolReplies: createToolReplies() };
}

function standbyEvents(state, standby) {
  if (state.standby === standby) return [];
  state.standby = standby;
  return [{ type: standby ? 'standby.start' : 'standby.end' }];
}

function workEvents(state) {
  const busy = isBusy(state.toolReplies);
  if (state.working === busy) return [];
  state.working = busy;
  return [{ type: busy ? 'work.start' : 'work.end' }];
}

function delegationEvents(message, state) {
  if (isClientDelegation(message)) return [{ type: 'notice', message: 'notice.noBackend' }];
  const { id, response_id: responseId } = message.delegation ?? {};
  if (responseId) state.backendResponses.set(id, responseId);
  return [];
}

function backendEvents({ delegation_id: delegationId, event }, state) {
  const events = [];
  if (event?.type === 'response.created') {
    state.backendResponses.set(delegationId, event.response.id);
    noteResponseStart(state.toolReplies, event.response.id);
  }
  if (event?.type === 'response.output_item.done' && event.item?.type === 'function_call') {
    noteToolCall(state.toolReplies, state.backendResponses.get(delegationId), event.item.call_id);
    events.push(functionCallEvent(event.item, 'delegate'));
  }
  if (BACKEND_ENDINGS.includes(event?.type)) noteResponseEnd(state.toolReplies, event.response.id);
  if (event?.type === 'response.failed') events.push({ type: 'error', message: event.response.error?.message || 'error.unknown' });
  return [...events, ...workEvents(state)];
}

function spokenBeforeBot(message, bot) {
  return Number.isFinite(message.end_ms) && Number.isFinite(bot?.startMs) && message.end_ms <= bot.startMs;
}

function newUserTurnEvents(message, state, at) {
  if (!state.bot) return openUserTurn(state, { inferred: true, at });
  if (spokenBeforeBot(message, state.bot)) return openUserTurn(state, { inferred: true, at, announce: false });
  return [...openUserTurn(state, { inferred: true, at }), ...cutBotTurn(state)];
}

function inputDeltaEvents(message, state, at) {
  const events = standbyEvents(state, false);
  if (!userTurnIsOpen(state)) events.push(...newUserTurnEvents(message, state, at));
  else if (!spokenBeforeBot(message, state.bot)) resumeUserTurn(state);
  events.push(...addUserText(state, message.delta, at));
  return events;
}

function outputDeltaEvents(message, state, at) {
  const events = [...standbyEvents(state, false), ...openBotTurn(state)];
  markUserTurnAnswered(state);
  state.bot.startMs ??= message.start_ms ?? null;
  events.push(...addBotText(state, message.delta, at));
  return events;
}

function usageEvents(message) {
  return [
    {
      type: 'usage',
      usage: {
        seconds: message.usage?.seconds ?? null,
        pausedSeconds: message.usage?.paused_seconds ?? null,
        contextRatio: message.context_window?.usage_ratio ?? null,
      },
    },
  ];
}

function closedEvents(message, state) {
  const events = [...finalizeUserTurn(state), ...closeBotTurn(state)];
  if (message.usage) events.push(...usageEvents(message));
  if (message.reason !== 'close_requested') events.push({ type: 'disconnected', reason: DISCONNECT_REASONS[message.reason] ?? 'other', code: null });
  events.push({ type: 'state', state: 'closed' });
  return events;
}

function normalize(message, state, at) {
  switch (message.type) {
    case 'session.started':
      return [
        { type: 'state', state: 'connected' },
        { type: 'state', state: 'ready' },
        ...standbyEvents(state, message.session?.wake_policy?.type === 'speech'),
      ];
    case 'session.updated':
      return [{ type: 'state', state: 'ready' }];
    case 'session.resumed':
      return standbyEvents(state, false);
    case 'session.paused':
      return standbyEvents(state, true);
    case 'session.input_transcript.delta':
      return inputDeltaEvents(message, state, at);
    case 'session.output_transcript.delta':
      return outputDeltaEvents(message, state, at);
    case 'session.thinking.appended':
      return wasTypedOver(state) ? cutBotTurn(state) : [];
    case 'session.usage.updated':
      return usageEvents(message);
    case 'session.delegation.created':
      return delegationEvents(message, state);
    case 'response.event':
      return backendEvents(message, state);
    case 'session.closed':
      return closedEvents(message, state);
    case 'error':
      return [{ type: 'error', message: message.error?.message || 'error.unknown' }];
    default:
      return [];
  }
}

function tick(state, at) {
  const events = [];
  if (userTurnIsOpen(state) && at - state.user.lastInputAt > TURN_IDLE_CLOSE_MS) events.push(...finalizeUserTurn(state));
  if (state.bot && at - state.bot.lastOutputAt > TURN_IDLE_CLOSE_MS) events.push(...closeBotTurn(state));
  return events;
}

function accumulateUsage(totals, usage) {
  return Object.fromEntries(USAGE_KEYS.map((key) => [key, usage[key] ?? totals[key] ?? null]));
}

function estimateCost(totals, prices) {
  const price = pricesWith(prices, PRICE_KEYS);
  if (!price || typeof totals.seconds !== 'number') return null;
  const billedSeconds = Math.max(totals.seconds, price.minimumBilledSeconds);
  const pausedSeconds = Math.min(totals.pausedSeconds ?? 0, billedSeconds);
  const standbyPerMinute = Number.isFinite(price.standbyPerMinute) ? price.standbyPerMinute : price.activePerMinute;
  return ((billedSeconds - pausedSeconds) * price.activePerMinute + pausedSeconds * standbyPerMinute) / 60;
}

export const openaiLiveAdapter = {
  id: 'openai-live',
  platformId: 'openai',
  liveTransport: 'openai-webrtc',
  credentialKinds: ['exchangeSdp', 'apiKey'],
  labelKey: 'engine.openaiLive',
  capabilities: { textInput: true, liveSettings: false },
  fields: FIELDS,
  webrtc: { exchangeSdp, waitForIceGathering: true },
  openRequest,
  updateMessages: () => [],
  textMessages,
  interruptMessages: () => [],
  farewellMessages,
  toolSupport: () => ({ calls: true, chooser: 'delegate' }),
  toolAnswerMessages,
  replyMessages,
  createState,
  normalize,
  tick,
  accumulateUsage,
  estimateCost,
  createMockScript: createLiveMockScript,
};
