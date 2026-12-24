import { OPENAI_LIVE_DATA } from '../data/engines.js';
import { pricesWith } from '../lib/prices.js';
import { createLiveMockScript } from './mock/live-script.js';
import {
  addBotText, addUserText, closeBotTurn, createTurns, finalizeUserTurn, markUserTurnAnswered, openBotTurn, openUserTurn, resumeUserTurn, userTurnIsOpen,
} from './turns.js';

const TURN_IDLE_CLOSE_MS = 1500;
const PRICE_KEYS = ['activePerMinute', 'minimumBilledSeconds'];
const USAGE_KEYS = ['seconds', 'pausedSeconds', 'contextRatio'];
const DEFAULT_EAGERNESS = 'medium';
const STANDBY_ON = { key: 'standby', values: [true] };
const DISCONNECT_REASONS = { expired: 'expired', content: 'content' };
const NO_BACKEND_REPLY = 'No tools or backend are connected to this conversation, so the task could not be done. Tell the caller that briefly and carry on talking.';

const FIELDS = [
  { key: 'model', group: 'model', type: 'combo', options: OPENAI_LIVE_DATA.models, default: OPENAI_LIVE_DATA.models[0], hidden: true, liveUpdate: false },
  { key: 'voice', group: 'voice', type: 'combo', options: OPENAI_LIVE_DATA.voices, default: OPENAI_LIVE_DATA.voices[0], liveUpdate: false },
  { key: 'instructions', group: 'prompt', type: 'textarea', default: '', liveUpdate: false },
  { key: 'speechEagerness', group: 'turn', type: 'select', options: ['low', 'medium', 'high'], default: DEFAULT_EAGERNESS, liveUpdate: false },
  { key: 'standby', group: 'turn', type: 'boolean', default: false, liveUpdate: false },
  { key: 'wakeVadThreshold', group: 'turn', type: 'number', min: 0, max: 1, step: 0.05, default: null, optional: true, liveUpdate: false, showWhen: STANDBY_ON },
  { key: 'idleTimeoutS', group: 'turn', type: 'number', min: 5, max: 60, step: 1, default: null, optional: true, liveUpdate: false, showWhen: STANDBY_ON },
  { key: 'delegationModel', group: 'delegation', type: 'text', default: '', liveUpdate: false },
];

function standbyConfig(settings) {
  if (!settings.standby) return {};
  const wakePolicy = settings.wakeVadThreshold === null ? { type: 'speech' } : { type: 'speech', vad_threshold: settings.wakeVadThreshold };
  return settings.idleTimeoutS === null ? { wake_policy: wakePolicy } : { wake_policy: wakePolicy, idle_timeout_s: Math.round(settings.idleTimeoutS) };
}

export function buildLiveSessionConfig(settings) {
  const config = {
    model: settings.model,
    instructions: settings.instructions,
    audio: { output: { voice: settings.voice } },
    ...standbyConfig(settings),
  };
  if (settings.speechEagerness !== DEFAULT_EAGERNESS) config.speech_eagerness = settings.speechEagerness;
  const delegationModel = settings.delegationModel.trim();
  if (delegationModel) config.delegation = { type: 'responses', responses: { model: delegationModel } };
  return config;
}

function openRequest(settings) {
  return { type: 'http.request', method: 'POST', path: '/v1/live/sessions', body: { session: buildLiveSessionConfig(settings) } };
}

async function exchangeSdp({ http, credential, request, offerSdp }) {
  const body = { ...request.body, transport: { type: 'webrtc', sdp: offerSdp } };
  const created = await http.post({ path: request.path, bearer: credential.apiKey, contentType: 'application/json', body: JSON.stringify(body), loggedBody: body });
  if (typeof created?.transport?.sdp !== 'string') throw new Error('error.noSdpAnswer');
  return created.transport.sdp;
}

function textMessages(text) {
  return [{ type: 'session.thinking.append', delegation_id: null, content: `The caller typed ${JSON.stringify(text)}. Reply aloud now.` }];
}

function farewellMessages() {
  return [{ type: 'session.close' }];
}

function isClientDelegation(message) {
  return message.type === 'session.delegation.created' && message.delegation?.target === 'client';
}

function replyMessages(message) {
  if (!isClientDelegation(message)) return [];
  return [{ type: 'session.commentary.append', delegation_id: message.delegation.id, content: NO_BACKEND_REPLY }];
}

function createState() {
  return { ...createTurns(), standby: false };
}

function standbyEvents(state, standby) {
  if (state.standby === standby) return [];
  state.standby = standby;
  return [{ type: standby ? 'standby.start' : 'standby.end' }];
}

function spokenBeforeBot(message, bot) {
  return Number.isFinite(message.end_ms) && Number.isFinite(bot?.startMs) && message.end_ms <= bot.startMs;
}

function newUserTurnEvents(message, state, at) {
  if (!state.bot) return openUserTurn(state, { inferred: true, at });
  if (spokenBeforeBot(message, state.bot)) return openUserTurn(state, { inferred: true, at, announce: false });
  return [...openUserTurn(state, { inferred: true, at }), ...closeBotTurn(state)];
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
  return [{
    type: 'usage',
    usage: {
      seconds: message.usage?.seconds ?? null,
      pausedSeconds: message.usage?.paused_seconds ?? null,
      contextRatio: message.context_window?.usage_ratio ?? null,
    },
  }];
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
      return [{ type: 'state', state: 'connected' }, { type: 'state', state: 'ready' }, ...standbyEvents(state, message.session?.wake_policy?.type === 'speech')];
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
    case 'session.usage.updated':
      return usageEvents(message);
    case 'session.delegation.created':
      return isClientDelegation(message) ? [{ type: 'notice', message: 'notice.noBackend' }] : [];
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
  replyMessages,
  createState,
  normalize,
  tick,
  accumulateUsage,
  estimateCost,
  createMockScript: createLiveMockScript,
};
