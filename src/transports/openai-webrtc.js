import { systemClock } from '../lib/clock.js';
import { redactSecrets, withoutSecretText } from '../lib/secret.js';
import { readCredential } from './credential.js';
import { httpErrorMessage, readBody, sendRequest } from './http.js';

const OPENAI_API_ORIGIN = 'https://api.openai.com';
const DATA_CHANNEL_LABEL = 'oai-events';
const ICE_GATHERING_TIMEOUT_MS = 10000;
const FAILED_CONNECTION_STATES = new Set(['failed', 'closed']);

export function createOpenAiHttpClient(fetchImpl, handlers) {
  async function post({ path, bearer, contentType, body, loggedBody }) {
    handlers.onRaw('client', { type: 'http.request', method: 'POST', path, contentType, body: loggedBody });
    const init = { method: 'POST', headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': contentType }, body };
    const response = await sendRequest({ fetchImpl, url: `${OPENAI_API_ORIGIN}${path}`, init, path, onRaw: handlers.onRaw });
    const responseBody = await readBody(response);
    handlers.onRaw('server', { type: 'http.response', path, status: response.status, body: redactSecrets(withoutSecretText(responseBody, bearer)) });
    if (!response.ok) throw new Error(httpErrorMessage(response.status, responseBody, bearer));
    return responseBody;
  }
  return { post };
}

async function exchangeThroughHost(exchangeSdp, offerSdp, onRaw) {
  onRaw('client', { type: 'host.sdp_offer', sdp: offerSdp });
  let answerSdp;
  try {
    answerSdp = await exchangeSdp(offerSdp);
  } catch (error) {
    globalThis.reportError?.(error);
    throw new Error('error.hostSdpExchange', { cause: error });
  }
  if (typeof answerSdp !== 'string' || !answerSdp.trim()) throw new Error('error.noSdpAnswer');
  onRaw('server', { type: 'host.sdp_answer', sdp: answerSdp });
  return answerSdp;
}

function iceGathered(peer, clock, closing) {
  if (peer.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const settle = (finish) => {
      clock.clearTimeout(timer);
      peer.removeEventListener('icegatheringstatechange', onChange);
      closing.removeEventListener('abort', onClose);
      finish();
    };
    const onChange = () => {
      if (peer.iceGatheringState === 'complete') settle(resolve);
    };
    const onClose = () => settle(resolve);
    const timer = clock.setTimeout(() => settle(() => reject(new Error('error.iceTimeout'))), ICE_GATHERING_TIMEOUT_MS);
    peer.addEventListener('icegatheringstatechange', onChange);
    closing.addEventListener('abort', onClose);
  });
}

function stopTracks(stream) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

export function createOpenAiWebRtcTransport({
  signaling,
  getCredential,
  openMicrophone,
  onMicrophone = () => {},
  onRemoteStream = () => {},
  fetchImpl = (...args) => globalThis.fetch(...args),
  createPeerConnection = () => new RTCPeerConnection(),
  createMediaStream = (tracks) => new MediaStream(tracks),
  clock = systemClock,
}) {
  const pendingMessages = [];
  const closing = new AbortController();
  const fetchUntilClosed = (url, init) => fetchImpl(url, { ...init, signal: closing.signal });
  let peer = null;
  let channel = null;
  let microphone = null;
  let microphoneMuted = false;
  let closed = false;
  let failed = false;

  function flushPending() {
    while (pendingMessages.length) channel.send(JSON.stringify(pendingMessages.shift()));
  }

  function fail(handlers, message) {
    if (closed || failed) return;
    failed = true;
    handlers.onError(message);
  }

  function applyMicrophoneMuted() {
    for (const track of microphone?.getTracks() ?? []) track.enabled = !microphoneMuted;
  }

  function parseMessage(data) {
    try {
      return JSON.parse(data);
    } catch {
      return undefined;
    }
  }

  function openDataChannel(handlers) {
    channel = peer.createDataChannel(DATA_CHANNEL_LABEL);
    channel.addEventListener('open', flushPending);
    channel.addEventListener('close', () => fail(handlers, 'error.connectionLost'));
    channel.addEventListener('message', (event) => {
      const message = parseMessage(event.data);
      if (message === undefined) handlers.onRaw('server', { type: 'unparsable.message', data: String(event.data) });
      else handlers.onMessage(message);
    });
  }

  async function offerSdp() {
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    if (!signaling.waitForIceGathering) return offer.sdp;
    await iceGathered(peer, clock, closing.signal);
    return peer.localDescription?.sdp ?? offer.sdp;
  }

  function answerSdp(context) {
    if (context.credential.exchangeSdp) return exchangeThroughHost(context.credential.exchangeSdp, context.offerSdp, context.onRaw);
    return signaling.exchangeSdp(context);
  }

  async function connect(request, handlers) {
    const sendLogged = (message) => {
      handlers.onRaw('client', message);
      send(message);
    };
    const credential = readCredential(await getCredential());
    if (closed) return;
    const stream = await openMicrophone();
    if (closed) {
      stopTracks(stream);
      return;
    }
    microphone = stream;
    applyMicrophoneMuted();
    onMicrophone(microphone);
    peer = createPeerConnection();
    for (const track of microphone.getTracks()) peer.addTrack(track, microphone);
    peer.addEventListener('track', (event) => onRemoteStream(event.streams[0] ?? createMediaStream([event.track])));
    peer.addEventListener('connectionstatechange', () => {
      handlers.onRaw('server', { type: 'webrtc.connection', state: peer.connectionState });
      if (FAILED_CONNECTION_STATES.has(peer.connectionState)) fail(handlers, 'error.connectionLost');
    });
    openDataChannel(handlers);
    const localSdp = await offerSdp();
    if (closed) return;
    const remoteSdp = await answerSdp({
      http: createOpenAiHttpClient(fetchUntilClosed, handlers),
      credential,
      request,
      offerSdp: localSdp,
      sendLogged,
      onRaw: handlers.onRaw,
    });
    if (closed) return;
    await peer.setRemoteDescription({ type: 'answer', sdp: remoteSdp });
  }

  function open(request, handlers) {
    return connect(request, handlers).catch((error) => fail(handlers, error?.message ?? String(error)));
  }

  function send(message) {
    if (channel?.readyState === 'open') channel.send(JSON.stringify(message));
    else pendingMessages.push(message);
  }

  function setMicrophoneMuted(muted) {
    microphoneMuted = muted;
    applyMicrophoneMuted();
  }

  function close() {
    closed = true;
    closing.abort();
    channel?.close();
    peer?.close();
    stopTracks(microphone);
  }

  return { open, send, close, setMicrophoneMuted, capabilities: { serverTruncates: true } };
}
