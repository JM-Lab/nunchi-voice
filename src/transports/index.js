import { checkCredential, readCredential } from './credential.js';
import { createGeminiWebSocketTransport } from './gemini-websocket.js';
import { createOpenAiWebRtcTransport } from './openai-webrtc.js';

const LIVE_TRANSPORTS = {
  'openai-webrtc': { audioDelivery: 'stream', create: (adapter, options) => createOpenAiWebRtcTransport({ signaling: adapter.webrtc, ...options }) },
  'gemini-websocket': { audioDelivery: 'pcm', create: (adapter, options) => createGeminiWebSocketTransport(options) },
};

export function liveAudioDelivery(adapter) {
  return LIVE_TRANSPORTS[adapter.liveTransport].audioDelivery;
}

export function createLiveTransport(adapter, options) {
  const getCredential = async () => checkCredential(adapter, readCredential(await options.getCredential()));
  return LIVE_TRANSPORTS[adapter.liveTransport].create(adapter, { ...options, getCredential });
}
