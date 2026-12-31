import { systemClock } from './clock.js';
import { createCostMeter, createPriceTable } from './cost.js';
import { createEmitter } from './emitter.js';
import { changedKeys, keysNeedingRestart } from './fields.js';
import { createRecordSecrets } from './record-secrets.js';

const TICK_MS = 250;
const FAREWELL_WAIT_MS = 3000;

export function createSession({ adapter, settings, transport, tools = [], prices = null, priceBook = null, clock = systemClock }) {
  const logSecrets = createRecordSecrets();
  const emitter = createEmitter();
  const adapterState = adapter.createState();
  const voicePrices = createPriceTable({ prices: { [settings.model]: prices } });
  const costMeter = createCostMeter({ currentPrices: () => priceBook?.current() ?? voicePrices });
  const openToolCalls = new Map();
  let currentSettings = { ...settings };
  let startedAt = 0;
  let tickTimer = null;
  let speakingBot = null;
  let typedTurnCount = 0;
  let farewellTimer = null;
  let live = false;
  let closing = false;
  let failed = false;
  let closed = false;

  function elapsedMs() {
    return clock.now() - startedAt;
  }

  function emitRaw(direction, message, audio = false) {
    const shown = logSecrets.scrub(logSecrets.mask(message));
    emitter.emit('raw', { direction, message: shown, at: elapsedMs(), audio });
  }

  function send(message) {
    emitRaw('client', message);
    transport.send(message);
  }

  function truncateAnswer({ itemId, startedAt: answerStartedAt }, at) {
    if (transport.capabilities?.serverTruncates) return;
    for (const message of adapter.interruptMessages({ itemId, playedMs: at - answerStartedAt })) send(message);
  }

  function letGo() {
    clock.clearInterval(tickTimer);
    clock.clearTimeout(farewellTimer);
    transport.close();
  }

  function finish() {
    if (closed) return;
    closed = true;
    letGo();
    emitter.emit('event', { type: 'state', state: 'closed', at: elapsedMs() });
  }

  function billedModel(part) {
    const models = adapter.billedModels?.(currentSettings, tools) ?? { voice: currentSettings.model };
    return models[part];
  }

  function noteState(state) {
    if (state === 'ready') live = true;
    if (state === 'failed') live = false;
  }

  function handleEvent(event) {
    if (event.type === 'state' && event.state === 'closed') {
      finish();
      return;
    }
    if (event.type === 'state') noteState(event.state);
    if (event.type === 'usage') costMeter.record({ ...event, model: billedModel(event.part ?? 'voice') });
    if (event.type === 'tool.call') openToolCalls.set(event.callId, { name: event.name, calledAt: event.at });
    emitter.emit('event', event);
    if (event.type === 'audio.out.start') speakingBot = { turnId: event.turnId, itemId: event.itemId, startedAt: event.at };
    if (event.type === 'interrupted' && speakingBot?.turnId === event.turnId) truncateAnswer(speakingBot, event.at);
    if (event.type === 'audio.out.end' && speakingBot?.turnId === event.turnId) speakingBot = null;
    if (event.type === 'tool.cancel') event.callIds.forEach((callId) => openToolCalls.delete(callId));
    if (event.type === 'usage') emitter.emit('cost', costMeter.report().dollars);
  }

  function handleAdapterEvents(events, at) {
    for (const event of events) handleEvent({ ...event, at: event.at ?? at });
  }

  function receiveAudio(pcmBase64) {
    if (closed) return;
    emitter.emit('audio', { pcmBase64, at: elapsedMs() });
  }

  function receive(message) {
    if (closed) return;
    const audioChunks = [adapter.audioChunk?.(message)].flat().filter(Boolean);
    emitRaw('server', message, audioChunks.length > 0);
    const at = elapsedMs();
    for (const chunk of audioChunks) receiveAudio(chunk);
    handleAdapterEvents(adapter.normalize(message, adapterState, at), at);
    if (closed || closing) return;
    for (const reply of adapter.replyMessages?.(message, adapterState) ?? []) send(reply);
  }

  function receiveTransportError(message) {
    if (closed || failed) return;
    if (closing) {
      finish();
      return;
    }
    const at = elapsedMs();
    failed = true;
    handleEvent({ type: 'error', message, at });
    handleEvent({ type: 'state', state: 'failed', at });
    letGo();
  }

  function receiveTransportReconnecting() {
    if (closed) return;
    handleEvent({ type: 'state', state: 'reconnecting', at: elapsedMs() });
  }

  function receiveTransportDisconnect({ reason, code }) {
    if (closed) return;
    const at = elapsedMs();
    handleEvent({ type: 'disconnected', reason, code, at });
    finish();
  }

  function tick() {
    if (!adapter.tick || closed) return;
    const at = elapsedMs();
    handleAdapterEvents(adapter.tick(adapterState, at), at);
  }

  function start() {
    startedAt = clock.now();
    emitter.emit('event', { type: 'state', state: 'connecting', at: 0 });
    transport.open(adapter.openRequest(currentSettings, { tools }), {
      onMessage: receive,
      onAudio: receiveAudio,
      onRaw: (direction, message) => {
        if (!closed) emitRaw(direction, message);
      },
      onMicrophoneStart: (chunkMs) => {
        if (!closed) adapter.noteMicrophoneStart?.(adapterState, elapsedMs() - chunkMs);
      },
      onError: receiveTransportError,
      onReconnecting: receiveTransportReconnecting,
      onDisconnect: receiveTransportDisconnect,
    });
    tickTimer = clock.setInterval(tick, TICK_MS);
  }

  function sendText(text) {
    if (!adapter.capabilities.textInput || closed || closing || failed || !text.trim()) return false;
    typedTurnCount += 1;
    for (const message of adapter.textMessages(text, adapterState)) send(message);
    handleEvent({ type: 'user.final', turnId: `typed-${typedTurnCount}`, text, typed: true, at: elapsedMs() });
    return true;
  }

  function answerTool(callId, { output = '', isError = false, durationMs = null, state = isError ? 'failed' : 'done' } = {}) {
    const call = openToolCalls.get(callId);
    if (!call || closed || closing || failed) return false;
    openToolCalls.delete(callId);
    const at = elapsedMs();
    for (const message of adapter.toolAnswerMessages({ callId, name: call.name, output, isError }, adapterState)) send(message);
    handleEvent({ type: 'tool.result', callId, name: call.name, output, isError, state, durationMs: durationMs ?? at - call.calledAt, at });
    return true;
  }

  function applySettings(nextSettings) {
    const restartKeys = adapter.capabilities.liveSettings
      ? keysNeedingRestart(adapter.fields, currentSettings, nextSettings)
      : changedKeys(currentSettings, nextSettings);
    if (restartKeys.length) return { applied: false, restartKeys };
    for (const message of adapter.updateMessages(nextSettings)) send(message);
    currentSettings = { ...nextSettings };
    return { applied: true, restartKeys: [] };
  }

  function sayFarewell() {
    const farewell = live && !closing ? (adapter.farewellMessages?.() ?? []) : [];
    for (const message of farewell) send(message);
    return farewell.length > 0;
  }

  function close({ immediate = false } = {}) {
    if (closed) return;
    const awaitingAnswer = sayFarewell();
    if (immediate || !awaitingAnswer) {
      finish();
      return;
    }
    closing = true;
    transport.setMicrophoneMuted?.(true);
    handleEvent({ type: 'state', state: 'closing', at: elapsedMs() });
    farewellTimer = clock.setTimeout(finish, FAREWELL_WAIT_MS);
  }

  return { on: emitter.on, cost: costMeter.report, start, sendText, answerTool, applySettings, close };
}
