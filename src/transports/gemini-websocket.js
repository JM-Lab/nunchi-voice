import { startPcmCapture } from '../audio/pcm-capture.js';
import { GEMINI_LIVE_DATA } from '../data/engines.js';
import { decodePcm16Base64, peakOf } from '../lib/pcm.js';
import { withoutSecretText } from '../lib/secret.js';
import { readCredential } from './credential.js';
import { geminiLiveUrl, requestGeminiToken } from './gemini-url.js';

const MIC_CHUNK_MS = 100;
const MIC_MIME_TYPE = `audio/pcm;rate=${GEMINI_LIVE_DATA.inputSampleRate}`;
const PEAK_DIGITS = 4;
const TOKEN_REUSE_MS = 25 * 60 * 1000;
const GO_AWAY_MARGIN_MS = 5000;
const STABLE_CONNECTION_MS = 60 * 1000;
const MAX_RECONNECT_TRIES = 2;
const RESUMABLE_CLOSE_CODES = new Set([1000, 1001, 1006]);
const POLICY_VIOLATION = 1008;
const INACTIVITY_REASON = /inactivity/i;

function decodeFrame(data) {
  return typeof data === 'string' ? data : new TextDecoder().decode(data);
}

function closeMessage(code, reason) {
  return reason ? `WebSocket ${code}: ${reason}` : 'error.connectionLost';
}

function isInactivityClose(event) {
  return event.code === POLICY_VIOLATION && INACTIVITY_REASON.test(event.reason ?? '');
}

function durationMs(duration) {
  const seconds = Number.parseFloat(duration);
  return Number.isFinite(seconds) ? seconds * 1000 : 0;
}

const silenceAsLongAs = (pcmBase64) => pcmBase64.replace(/[^=]/g, 'A');

function stopTracks(stream) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

export function createGeminiWebSocketTransport({
  getCredential,
  openMicrophone,
  audioContext = null,
  workletUrl,
  onMicrophone = () => {},
  createWebSocket = (url) => new WebSocket(url),
  fetchImpl = (...args) => globalThis.fetch(...args),
  startCapture = startPcmCapture,
  setTimer = (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimer = (timer) => clearTimeout(timer),
  now = () => Date.now(),
}) {
  const pendingMessages = [];
  let socket = null;
  let setupRequest = null;
  let token = null;
  let tokenAt = 0;
  let resumeHandle = null;
  let microphone = null;
  let capture = null;
  let handlers = null;
  let ready = false;
  let micMuted = false;
  let sendsSilence = false;
  let sentMicChunks = 0;
  let modelTalking = false;
  let goAwayTimer = null;
  let reconnectTries = 0;
  let readyAt = null;
  let closed = false;
  let captureContext = audioContext;
  let ownsCaptureContext = false;

  function useCaptureContext() {
    if (captureContext) return captureContext;
    captureContext = new AudioContext();
    ownsCaptureContext = true;
    return captureContext;
  }

  function sendNow(message) {
    socket.send(JSON.stringify(message));
  }

  function noteFirstChunk(pcmBase64) {
    handlers.onMicrophoneStart?.(MIC_CHUNK_MS);
    handlers.onRaw('client', {
      type: 'microphone.first_chunk',
      chunkMs: MIC_CHUNK_MS,
      peak: Number(peakOf(decodePcm16Base64(pcmBase64)).toFixed(PEAK_DIGITS)),
      contextState: captureContext.state,
    });
  }

  function sendMicChunk(pcmBase64) {
    if (!ready || (micMuted && !sendsSilence) || closed) return;
    sentMicChunks += 1;
    if (sentMicChunks === 1) noteFirstChunk(pcmBase64);
    sendNow({ realtimeInput: { audio: { data: micMuted ? silenceAsLongAs(pcmBase64) : pcmBase64, mimeType: MIC_MIME_TYPE } } });
  }

  async function startMicrophoneStream() {
    const context = useCaptureContext();
    await context.resume?.();
    capture = await startCapture(microphone, {
      context,
      workletUrl,
      targetRate: GEMINI_LIVE_DATA.inputSampleRate,
      chunkMs: MIC_CHUNK_MS,
      onChunk: sendMicChunk,
    });
    if (closed) {
      capture.stop();
      return;
    }
    handlers.onRaw('client', {
      type: 'microphone.stream',
      mimeType: MIC_MIME_TYPE,
      chunkMs: MIC_CHUNK_MS,
      contextState: context.state,
      note: 'audio chunks are sent but not logged',
    });
  }

  function fail(message) {
    if (!closed) handlers.onError(message);
  }

  function becomeReady() {
    ready = true;
    readyAt = now();
    while (pendingMessages.length) sendNow(pendingMessages.shift());
  }

  function noteTurn(serverContent) {
    if (serverContent.modelTurn) modelTalking = true;
    if (serverContent.turnComplete || serverContent.interrupted) modelTalking = serverContent.interactionStatus === 'IN_PROGRESS';
    if (serverContent.interactionStatus === 'IDLE') modelTalking = false;
  }

  function scheduleGoAway(goAway) {
    if (goAwayTimer !== null || !resumeHandle) return;
    if (!modelTalking) {
      reconnect('goAway');
      return;
    }
    goAwayTimer = setTimer(() => reconnect('goAway'), Math.max(0, durationMs(goAway.timeLeft) - GO_AWAY_MARGIN_MS));
  }

  function receiveFrame(event) {
    let message;
    try {
      message = JSON.parse(decodeFrame(event.data));
    } catch {
      handlers.onRaw('server', { type: 'unparsable.message', data: String(event.data) });
      return;
    }
    handlers.onMessage(message);
    const update = message.sessionResumptionUpdate;
    if (update?.resumable && update.newHandle) resumeHandle = update.newHandle;
    if (message.serverContent) noteTurn(message.serverContent);
    if (message.setupComplete && !ready) becomeReady();
    if (message.goAway) scheduleGoAway(message.goAway);
    if (goAwayTimer !== null && !modelTalking && message.serverContent) reconnect('goAway');
  }

  function receiveClose(event) {
    if (closed) return;
    ready = false;
    const reason = withoutSecretText(event.reason ?? '', token);
    handlers.onRaw('server', { type: 'websocket.close', code: event.code, reason });
    if (isInactivityClose(event) && handlers.onDisconnect) {
      handlers.onDisconnect({ reason: 'idle', code: event.code });
      return;
    }
    if (resumeHandle && (goAwayTimer !== null || RESUMABLE_CLOSE_CODES.has(event.code))) {
      reconnect('closed');
      return;
    }
    fail(closeMessage(event.code, reason));
  }

  function openSocket(request) {
    handlers.onRaw('client', { type: 'websocket.open', url: withoutSecretText(geminiLiveUrl({ token }), encodeURIComponent(token)) });
    const opened = createWebSocket(geminiLiveUrl({ token }));
    socket = opened;
    opened.binaryType = 'arraybuffer';
    opened.addEventListener('open', () => {
      if (socket !== opened) return;
      handlers.onRaw('client', request);
      sendNow(request);
    });
    opened.addEventListener('message', (event) => {
      if (socket === opened) receiveFrame(event);
    });
    opened.addEventListener('close', (event) => {
      if (socket === opened) receiveClose(event);
    });
  }

  async function buyToken() {
    const credential = readCredential(await getCredential());
    if (closed) return null;
    return issueToken(credential);
  }

  async function issueToken(credential) {
    const issued = credential.token ?? (await requestGeminiToken({ apiKey: credential.apiKey, fetchImpl, onRaw: handlers.onRaw }));
    tokenAt = now();
    return issued;
  }

  function reconnect(reason) {
    resume(reason).catch((error) => fail(error?.message ?? String(error)));
  }

  async function resume(reason) {
    if (closed) return;
    clearTimer(goAwayTimer);
    goAwayTimer = null;
    modelTalking = false;
    if (readyAt !== null && now() - readyAt > STABLE_CONNECTION_MS) reconnectTries = 0;
    readyAt = null;
    reconnectTries += 1;
    if (reconnectTries > MAX_RECONNECT_TRIES) {
      fail('error.reconnectFailed');
      return;
    }
    ready = false;
    const previous = socket;
    socket = null;
    previous?.close();
    handlers.onReconnecting?.(reason);
    handlers.onRaw('client', { type: 'websocket.resume', reason, try: reconnectTries });
    if (reconnectTries > 1 || now() - tokenAt > TOKEN_REUSE_MS) token = await buyToken();
    if (closed || token === null) return;
    openSocket({ setup: { ...setupRequest.setup, sessionResumption: { handle: resumeHandle } } });
  }

  async function connect(request) {
    const credential = readCredential(await getCredential());
    if (closed) return;
    const stream = await openMicrophone();
    if (closed) {
      stopTracks(stream);
      return;
    }
    microphone = stream;
    onMicrophone(microphone);
    startMicrophoneStream().catch((error) => fail(error?.message ?? String(error)));
    token = await issueToken(credential);
    if (closed) return;
    setupRequest = request;
    openSocket(request);
  }

  function open(request, sessionHandlers) {
    handlers = sessionHandlers;
    return connect(request).catch((error) => fail(error?.message ?? String(error)));
  }

  function send(message) {
    if (ready) sendNow(message);
    else pendingMessages.push(message);
  }

  function setMicrophoneMuted(muted, { keepsAwake = false } = {}) {
    micMuted = muted;
    sendsSilence = muted && keepsAwake;
    for (const track of microphone?.getTracks() ?? []) track.enabled = !muted;
    if (!muted || sendsSilence || !ready) return;
    const streamEnd = { realtimeInput: { audioStreamEnd: true } };
    handlers.onRaw('client', streamEnd);
    sendNow(streamEnd);
  }

  function close() {
    closed = true;
    ready = false;
    clearTimer(goAwayTimer);
    capture?.stop();
    socket?.close();
    stopTracks(microphone);
    if (ownsCaptureContext) captureContext.close().catch(() => {});
  }

  return { open, send, close, setMicrophoneMuted, capabilities: { serverTruncates: true } };
}
