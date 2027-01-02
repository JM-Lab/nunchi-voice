import { FakeAudioContext, FakeAudioWorkletNode, installFakeAudio } from './fake-audio.js';
import { installFakeDom } from './fake-dom.js';

export function createMemoryStorage() {
  const values = new Map();
  return {
    getItem: (name) => (values.has(name) ? values.get(name) : null),
    setItem: (name, value) => values.set(name, String(value)),
    removeItem: (name) => values.delete(name),
    keys: () => [...values.keys()],
    dump: () => JSON.stringify([...values]),
  };
}

function createListeners() {
  const listeners = {};
  return {
    add: (type, listener) => {
      listeners[type] = listener;
    },
    remove: (type) => {
      delete listeners[type];
    },
    fire: (type, event = {}) => listeners[type]?.(event),
  };
}

class FakeWebSocket {
  static opened = [];

  constructor(url) {
    this.url = url;
    this.sent = [];
    this.closed = false;
    this.listeners = createListeners();
    FakeWebSocket.opened.push(this);
  }

  addEventListener(type, listener) {
    this.listeners.add(type, listener);
  }

  send(data) {
    this.sent.push(JSON.parse(data));
  }

  close() {
    this.closed = true;
  }

  accept() {
    this.listeners.fire('open');
  }

  deliver(message) {
    this.listeners.fire('message', { data: JSON.stringify(message) });
  }

  drop(code, reason = '') {
    this.listeners.fire('close', { code, reason });
  }
}

class FakeDataChannel {
  constructor(label) {
    this.label = label;
    this.readyState = 'connecting';
    this.sent = [];
    this.listeners = createListeners();
  }

  addEventListener(type, listener) {
    this.listeners.add(type, listener);
  }

  send(data) {
    this.sent.push(JSON.parse(data));
  }

  close() {
    this.readyState = 'closed';
  }

  accept() {
    this.readyState = 'open';
    this.listeners.fire('open');
  }

  deliver(message) {
    this.listeners.fire('message', { data: JSON.stringify(message) });
  }

  sentTypes() {
    return this.sent.map((message) => message.type);
  }
}

class FakePeerConnection {
  static opened = [];
  static nextGatheringState = 'complete';

  constructor() {
    this.connectionState = 'new';
    this.iceGatheringState = FakePeerConnection.nextGatheringState;
    FakePeerConnection.nextGatheringState = 'complete';
    this.localDescription = null;
    this.remoteDescription = null;
    this.tracks = [];
    this.channel = null;
    this.closed = false;
    this.listeners = createListeners();
    FakePeerConnection.opened.push(this);
  }

  addTrack(track) {
    this.tracks.push(track);
  }

  addEventListener(type, listener) {
    this.listeners.add(type, listener);
  }

  removeEventListener(type) {
    this.listeners.remove(type);
  }

  createDataChannel(label) {
    this.channel = new FakeDataChannel(label);
    return this.channel;
  }

  async createOffer() {
    return { type: 'offer', sdp: 'v=0 fake offer' };
  }

  async setLocalDescription(description) {
    this.localDescription = description;
  }

  async setRemoteDescription(description) {
    this.remoteDescription = description;
  }

  close() {
    this.closed = true;
  }

  sendRemoteTrack() {
    this.listeners.fire('track', { streams: [{ id: 'remote-audio' }] });
  }

  finishGathering(sdpWithCandidates) {
    this.iceGatheringState = 'complete';
    this.localDescription = { type: 'offer', sdp: sdpWithCandidates };
    this.listeners.fire('icegatheringstatechange');
  }

  fail() {
    this.connectionState = 'failed';
    this.listeners.fire('connectionstatechange');
  }
}

function jsonResponse(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { ok: status >= 200 && status < 300, status, text: async () => text, json: async () => JSON.parse(text), arrayBuffer: async () => new ArrayBuffer(8) };
}

export function installFakeBrowser() {
  const dom = installFakeDom();
  installFakeAudio();
  const routes = [];
  const requests = [];
  const pageListeners = [];
  const microphones = [];
  const microphoneRequests = [];
  const microphoneRefusals = [];
  const reportedErrors = [];
  const clipboard = [];
  FakeWebSocket.opened.length = 0;
  FakePeerConnection.opened.length = 0;

  function abandoned(signal) {
    const refusal = () => new DOMException('The user aborted a request.', 'AbortError');
    return new Promise((resolve, reject) => {
      if (signal?.aborted) reject(refusal());
      signal?.addEventListener('abort', () => reject(refusal()), { once: true });
    });
  }

  async function fakeFetch(url, options = {}) {
    const address = String(url);
    if (options.signal?.aborted) return abandoned(options.signal);
    const route = routes.find((candidate) => address.includes(candidate.fragment));
    if (!route) return jsonResponse(404, { error: { message: `no fake route for ${address}` } });
    requests.push({ url: address, method: options.method ?? 'GET', headers: options.headers ?? {}, body: options.body ?? null });
    const answer = await Promise.race([route.respond({ url: address, options }), abandoned(options.signal)]);
    return jsonResponse(answer.status ?? 200, answer.body ?? {});
  }

  function openFakeMicrophone() {
    const track = {
      enabled: true,
      stopped: false,
      addEventListener: () => {},
      stop: () => {
        track.stopped = true;
      },
    };
    microphones.push(track);
    return { getTracks: () => [track] };
  }

  Object.assign(globalThis, {
    addEventListener: (type, listener, options = {}) => pageListeners.push({ type, listener, signal: options.signal }),
    location: { search: '', href: 'http://localhost/tools/nunchi-voice/' },
    window: { devicePixelRatio: 1 },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ color: '#000' }),
    WebSocket: FakeWebSocket,
    RTCPeerConnection: FakePeerConnection,
    MediaStream: class {
      constructor(tracks) {
        this.tracks = tracks;
      }
    },
    OfflineAudioContext: class {
      async decodeAudioData() {
        return { getChannelData: () => new Float32Array(2400) };
      }
    },
    fetch: fakeFetch,
    reportError: (error) => reportedErrors.push(error),
  });
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      mediaDevices: {
        getUserMedia: async (constraints) => {
          microphoneRequests.push(constraints);
          if (microphoneRefusals.length) throw Object.assign(new Error('refused by the fake browser'), { name: microphoneRefusals.shift() });
          return openFakeMicrophone();
        },
      },
      clipboard: {
        writeText: async (text) => {
          clipboard.push(text);
        },
      },
    },
    configurable: true,
  });

  return {
    dom,
    requests,
    microphones,
    microphoneRequests,
    refuseMicrophoneOnce: (errorName) => microphoneRefusals.push(errorName),
    reportedErrors,
    clipboard,
    sockets: FakeWebSocket.opened,
    peers: FakePeerConnection.opened,
    audioContexts: FakeAudioContext.instances,
    microphoneTaps: FakeAudioWorkletNode.instances,
    route: (fragment, respond) => {
      const route = { fragment, respond };
      routes.unshift(route);
      return () => routes.splice(routes.indexOf(route), 1);
    },
    gatherIceSlowly: () => {
      FakePeerConnection.nextGatheringState = 'gathering';
    },
    firePage: (type) => {
      for (const entry of pageListeners) if (entry.type === type && !entry.signal?.aborted) entry.listener();
    },
    listeningCount: (type) => pageListeners.filter((entry) => entry.type === type && !entry.signal?.aborted).length,
  };
}

export const settle = (milliseconds = 0) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const POLL_MS = 20;

export async function until(isTrue, { timeoutMs = 5000, what = 'the awaited state' } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (!isTrue()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await settle(POLL_MS);
  }
}
