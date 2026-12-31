import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geminiLiveUrl } from '../src/transports/gemini-url.js';
import { createGeminiWebSocketTransport } from '../src/transports/gemini-websocket.js';

const API_KEY = 'AIzaFakeKeyForTests1234';
const ISSUED_TOKEN = 'auth_tokens/issuedTokenForTests5678';
const SETUP = { setup: { model: 'models/gemini-3.8-live' } };

function createFakeSocket() {
  const listeners = {};
  const socket = {
    url: null,
    sent: [],
    closed: false,
    addEventListener: (type, listener) => {
      listeners[type] = listener;
    },
    send: (data) => socket.sent.push(JSON.parse(data)),
    close: () => {
      socket.closed = true;
    },
    fire: (type, event = {}) => listeners[type]?.(event),
  };
  return socket;
}

function createFakeMicrophone() {
  const track = {
    enabled: true,
    stopped: false,
    stop: () => {
      track.stopped = true;
    },
  };
  return { track, stream: { getTracks: () => [track] } };
}

function tokenServer(respond = () => ({ status: 200, body: { name: ISSUED_TOKEN } })) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const { status, body } = await respond();
    return { ok: status >= 200 && status < 300, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
  };
  return { calls, fetchImpl };
}

async function openTransport({
  openMicrophone,
  getCredential = async () => ({ apiKey: API_KEY }),
  server = tokenServer(),
  clock = { now: 0, timers: [] },
} = {}) {
  const socket = createFakeSocket();
  const sockets = [];
  const reconnects = [];
  const disconnects = [];
  const microphone = createFakeMicrophone();
  const starts = [];
  const capture = { onChunk: null, options: null, stopped: false, startCount: 0 };
  const raws = [];
  const messages = [];
  const errors = [];
  const transport = createGeminiWebSocketTransport({
    getCredential,
    openMicrophone: openMicrophone ?? (async () => microphone.stream),
    audioContext: { state: 'running', resume: async () => {} },
    workletUrl: 'https://cdn.example.test/app/pcm-capture-worklet.js',
    createWebSocket: (url) => {
      const next = sockets.length ? createFakeSocket() : socket;
      next.url = url;
      sockets.push(next);
      return next;
    },
    setTimer: (callback, delayMs) => clock.timers.push({ callback, delayMs }),
    clearTimer: () => {},
    now: () => clock.now,
    fetchImpl: server.fetchImpl,
    startCapture: async (stream, options) => {
      capture.startCount += 1;
      capture.options = options;
      capture.onChunk = options.onChunk;
      return {
        stop: () => {
          capture.stopped = true;
        },
      };
    },
  });
  const opened = transport.open(SETUP, {
    onMicrophoneStart: (chunkMs) => starts.push(chunkMs),
    onMessage: (message) => messages.push(message),
    onRaw: (direction, message) => raws.push({ direction, message }),
    onError: (message) => errors.push(message),
    onReconnecting: (reason) => reconnects.push(reason),
    onDisconnect: (detail) => disconnects.push(detail),
  });
  if (!openMicrophone) await opened;
  return { transport, socket, sockets, microphone, capture, raws, messages, errors, starts, opened, server, reconnects, disconnects, clock };
}

const frame = (message) => ({ data: new TextEncoder().encode(JSON.stringify(message)).buffer });

test('a key first buys a one-use token, then the socket opens with that token and neither secret reaches the log', async () => {
  const { socket, raws, server } = await openTransport();
  assert.equal(server.calls.length, 1);
  const [{ url, init }] = server.calls;
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/auth_tokens');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['x-goog-api-key'], API_KEY);
  const body = JSON.parse(init.body);
  assert.equal(body.uses, 1);
  assert.equal(body.bidiGenerateContentSetup, undefined, 'the setup the screen sends stays in charge');
  const minutesLeft = (time) => (Date.parse(time) - Date.now()) / 60000;
  assert.ok(minutesLeft(body.expireTime) > 29 && minutesLeft(body.expireTime) <= 30);
  assert.ok(minutesLeft(body.newSessionExpireTime) > 0.9 && minutesLeft(body.newSessionExpireTime) <= 1);
  assert.equal(socket.url, geminiLiveUrl({ token: ISSUED_TOKEN }));
  assert.match(socket.url, /v1beta\.GenerativeService\.BidiGenerateContentConstrained\?access_token=auth_tokens%2F/);
  assert.doesNotMatch(socket.url, /[?&]key=/);
  const logged = JSON.stringify(raws);
  assert.ok(!logged.includes(API_KEY) && !logged.includes(ISSUED_TOKEN));
  assert.deepEqual(
    raws.map((entry) => entry.message.type).filter((type) => type !== 'microphone.stream'),
    ['http.request', 'http.response', 'websocket.open'],
  );
  const answer = raws.find((entry) => entry.message.type === 'http.response').message;
  assert.equal(answer.status, 200);
  assert.equal(answer.body.name, '[REDACTED]');
  assert.match(raws.at(-1).message.url, /access_token=\[REDACTED\]$/);
});

test('a failed token request is a readable error and never falls back to the key in the url', async () => {
  const server = tokenServer(() => ({ status: 400, body: { error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } } }));
  const { socket, errors, raws } = await openTransport({ server });
  assert.deepEqual(errors, ['HTTP 400: API key not valid. Please pass a valid API key.']);
  assert.equal(socket.url, null);
  assert.equal(raws.at(-1).message.status, 400);
  assert.ok(!JSON.stringify(raws).includes(API_KEY));
});

test('a token answer without a name is an error and opens nothing', async () => {
  const { socket, errors } = await openTransport({ server: tokenServer(() => ({ status: 200, body: {} })) });
  assert.deepEqual(errors, ['error.noClientSecret']);
  assert.equal(socket.url, null);
});

test('stopping while the token is on its way opens no socket', async () => {
  let answer = null;
  const server = tokenServer(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  const { transport, socket, errors, opened } = await openTransport({ server, openMicrophone: async () => createFakeMicrophone().stream });
  while (!answer) await new Promise((resolve) => setTimeout(resolve));
  transport.close();
  answer({ status: 200, body: { name: ISSUED_TOKEN } });
  await opened;
  assert.equal(socket.url, null);
  assert.deepEqual(errors, []);
});

test('setup goes first on open, other sends wait for setup complete, then the microphone streams', async () => {
  const { transport, socket, capture, messages } = await openTransport();
  transport.send({ realtimeInput: { text: 'early' } });
  socket.fire('open');
  assert.deepEqual(socket.sent, [SETUP]);
  socket.fire('message', frame({ setupComplete: {} }));
  await new Promise((resolve) => setTimeout(resolve));
  assert.deepEqual(messages, [{ setupComplete: {} }]);
  assert.deepEqual(socket.sent[1], { realtimeInput: { text: 'early' } });
  assert.equal(capture.options.targetRate, 16000);
  assert.equal(capture.options.workletUrl, 'https://cdn.example.test/app/pcm-capture-worklet.js');
  capture.onChunk('UENN');
  assert.deepEqual(socket.sent.at(-1), { realtimeInput: { audio: { data: 'UENN', mimeType: 'audio/pcm;rate=16000' } } });
});

test('muting stops the chunks and tells the server the stream paused; close releases everything', async () => {
  const { transport, socket, microphone, capture } = await openTransport();
  socket.fire('open');
  socket.fire('message', frame({ setupComplete: {} }));
  await new Promise((resolve) => setTimeout(resolve));
  transport.setMicrophoneMuted(true);
  assert.equal(microphone.track.enabled, false);
  assert.deepEqual(socket.sent.at(-1), { realtimeInput: { audioStreamEnd: true } });
  const sentBefore = socket.sent.length;
  capture.onChunk('UENN');
  assert.equal(socket.sent.length, sentBefore);
  transport.setMicrophoneMuted(true, { keepsAwake: true });
  assert.equal(socket.sent.length, sentBefore, 'a pause that stays awake is not told as the end of the sound');
  capture.onChunk('UENNUA==');
  assert.equal(socket.sent.at(-1).realtimeInput.audio.data, 'AAAAAA==');
  transport.close();
  assert.ok(socket.closed && capture.stopped && microphone.track.stopped);
  const sentAtTheEnd = socket.sent.length;
  transport.setMicrophoneMuted(true);
  assert.equal(socket.sent.length, sentAtTheEnd, 'nothing is sent on a closed connection');
});

test('a server close becomes a readable error and a text frame is read too', async () => {
  const { transport, socket, messages, errors } = await openTransport();
  socket.fire('message', { data: '{"setupComplete":{}}' });
  assert.deepEqual(messages, [{ setupComplete: {} }]);
  socket.fire('close', { code: 1007, reason: 'API key not valid' });
  assert.deepEqual(errors, ['WebSocket 1007: API key not valid']);
  const sentBefore = socket.sent.length;
  transport.setMicrophoneMuted(true);
  assert.equal(socket.sent.length, sentBefore);
});

test('the first microphone chunk tells the session when the audio stream started', async () => {
  const { socket, capture, starts, raws } = await openTransport();
  socket.fire('open');
  socket.fire('message', frame({ setupComplete: {} }));
  await new Promise((resolve) => setTimeout(resolve));
  capture.onChunk('UENN');
  capture.onChunk('UENN');
  assert.deepEqual(starts, [100]);
  assert.equal(raws.filter((entry) => entry.message.type === 'microphone.first_chunk').length, 1);
});

test('stopping while the browser still asks for the microphone releases it once it arrives', async () => {
  const microphone = createFakeMicrophone();
  let grant = null;
  const { transport, socket, opened } = await openTransport({
    openMicrophone: () =>
      new Promise((resolve) => {
        grant = resolve;
      }),
  });
  transport.close();
  grant(microphone.stream);
  await opened;
  assert.equal(microphone.track.stopped, true);
  assert.equal(socket.url, null, 'no connection is opened after stopping');
});

test('a host token skips the token request, goes to the constrained endpoint and is masked in the log', async () => {
  const token = 'auth_tokens/abcdefghijklmnopqrstuvwxyz';
  const { socket, raws, server } = await openTransport({ getCredential: async () => ({ token, apiKey: API_KEY }) });
  assert.equal(server.calls.length, 0, 'a host token connects straight away');
  assert.equal(socket.url, geminiLiveUrl({ token }));
  assert.match(socket.url, /v1beta\.GenerativeService\.BidiGenerateContentConstrained\?access_token=auth_tokens%2F/);
  assert.ok(!JSON.stringify(raws).includes(token) && !JSON.stringify(raws).includes(API_KEY));
});

test('no usable credential is an error before the microphone is asked for', async () => {
  let microphoneAsked = false;
  const { socket, errors, opened } = await openTransport({
    getCredential: async () => ({ apiKey: '   ' }),
    openMicrophone: async () => {
      microphoneAsked = true;
      return createFakeMicrophone().stream;
    },
  });
  await opened;
  assert.deepEqual(errors, ['error.noCredential']);
  assert.equal(microphoneAsked, false);
  assert.equal(socket.url, null);
});

test('a failing credential function is reported, and stopping while it runs opens nothing', async () => {
  const failing = await openTransport({
    getCredential: async () => {
      throw new Error('token server is down');
    },
  });
  assert.deepEqual(failing.errors, ['token server is down']);
  let release = null;
  const slow = await openTransport({
    getCredential: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
    openMicrophone: async () => assert.fail('the microphone must not open after stop'),
  });
  slow.transport.close();
  release({ apiKey: API_KEY });
  await slow.opened;
  assert.equal(slow.socket.url, null);
  assert.deepEqual(slow.errors, []);
});

async function readySession(options) {
  const opened = await openTransport(options);
  opened.socket.fire('open');
  opened.socket.fire('message', frame({ setupComplete: {} }));
  await Promise.resolve();
  opened.socket.fire('message', frame({ sessionResumptionUpdate: { newHandle: 'handle-1', resumable: true } }));
  return opened;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('go away while the model is quiet resumes at once on a new socket with the same token and the last handle', async () => {
  const { socket, sockets, server, reconnects, errors, raws } = await readySession();
  socket.fire('message', frame({ goAway: { timeLeft: '50s' } }));
  await settle();
  assert.equal(socket.closed, true);
  assert.equal(sockets.length, 2);
  assert.equal(sockets[1].url, sockets[0].url, 'the token is used again within its lifetime');
  assert.equal(server.calls.length, 1);
  assert.deepEqual(reconnects, ['goAway']);
  sockets[1].fire('open');
  assert.deepEqual(sockets[1].sent[0], { setup: { ...SETUP.setup, sessionResumption: { handle: 'handle-1' } } });
  socket.fire('close', { code: 1000 });
  assert.deepEqual(errors, [], 'the old socket closing is not an error');
  assert.ok(raws.some(({ message }) => message.type === 'websocket.resume'));
});

test('go away while the model talks waits for the end of its turn, or for the time left', async () => {
  const { socket, sockets, clock } = await readySession();
  socket.fire('message', frame({ serverContent: { modelTurn: { parts: [] } } }));
  socket.fire('message', frame({ goAway: { timeLeft: '20s' } }));
  await settle();
  assert.equal(sockets.length, 1);
  assert.equal(clock.timers[0].delayMs, 15000);
  socket.fire('message', frame({ serverContent: { turnComplete: true } }));
  await settle();
  assert.equal(sockets.length, 2);
});

test('a connection that drops right after every setup gives up, while one that held for a while starts counting again', async () => {
  const clock = { now: 0, timers: [] };
  const { socket, sockets, errors } = await readySession({ clock });
  const dropAfterSetup = async (index) => {
    sockets[index].fire('open');
    sockets[index].fire('message', frame({ setupComplete: {} }));
    await settle();
    clock.now += 1000;
    sockets[index].fire('close', { code: 1006 });
    await settle();
  };
  clock.now = 2 * 60 * 1000;
  socket.fire('close', { code: 1006 });
  await settle();
  await dropAfterSetup(1);
  assert.equal(sockets.length, 3, 'two quick drops in a row are still retried');
  assert.deepEqual(errors, []);
  await dropAfterSetup(2);
  assert.deepEqual(errors, ['error.reconnectFailed'], 'a third quick drop gives up instead of looping');
});

test('go away while a thinking model has ended its turn waits until it is idle', async () => {
  const { socket, sockets } = await readySession();
  socket.fire('message', frame({ serverContent: { modelTurn: { parts: [] } } }));
  socket.fire('message', frame({ serverContent: { turnComplete: true, interactionStatus: 'IN_PROGRESS' } }));
  socket.fire('message', frame({ goAway: { timeLeft: '40s' } }));
  socket.fire('message', frame({ serverContent: { outputTranscription: { text: 'Let me see' } } }));
  await settle();
  assert.equal(sockets.length, 1, 'the answer is still coming');
  socket.fire('message', frame({ serverContent: { turnComplete: true, interactionStatus: 'IDLE' } }));
  await settle();
  assert.equal(sockets.length, 2);
});

test('a dropped connection with a handle resumes, without one it is an error', async () => {
  const resumed = await readySession();
  resumed.socket.fire('close', { code: 1006 });
  await settle();
  assert.equal(resumed.sockets.length, 2);
  assert.deepEqual(resumed.errors, []);
  const plain = await openTransport();
  plain.socket.fire('open');
  plain.socket.fire('close', { code: 1006 });
  assert.deepEqual(plain.errors, ['error.connectionLost']);
});

test('closing for inactivity is a disconnect, not an error, and is never resumed', async () => {
  const { socket, sockets, errors, disconnects } = await readySession();
  socket.fire('close', { code: 1008, reason: 'Session closed due to client inactivity.' });
  await settle();
  assert.deepEqual(disconnects, [{ reason: 'idle', code: 1008 }]);
  assert.deepEqual(errors, []);
  assert.equal(sockets.length, 1);
});

test('an old token is replaced before resuming, and a resume that keeps failing gives up', async () => {
  const clock = { now: 0, timers: [] };
  const { socket, sockets, server, errors } = await readySession({ clock });
  clock.now = 26 * 60 * 1000;
  socket.fire('close', { code: 1006 });
  await settle();
  assert.equal(server.calls.length, 2, 'a fresh token is bought');
  sockets[1].fire('close', { code: 1006 });
  await settle();
  assert.equal(sockets.length, 3);
  sockets[2].fire('close', { code: 1006 });
  await settle();
  assert.deepEqual(errors, ['error.reconnectFailed']);
});

test('stopping while the microphone stream is still being set up stops it as soon as it exists', async () => {
  const { transport, socket, capture } = await openTransport();
  socket.fire('open');
  socket.fire('message', frame({ setupComplete: {} }));
  transport.close();
  await new Promise((resolve) => setTimeout(resolve));
  assert.equal(capture.stopped, true);
  assert.equal(socket.sent.length, 1, 'only the setup was sent');
});

test('the microphone stream is made ready before the connection, once, and nothing is sent until then', async () => {
  const { socket, capture, raws } = await openTransport();
  assert.equal(capture.startCount, 1);
  capture.onChunk('AAAA');
  socket.fire('open');
  capture.onChunk('AAAA');
  assert.equal(socket.sent.filter((message) => message.realtimeInput?.audio).length, 0);
  socket.fire('message', frame({ setupComplete: {} }));
  socket.fire('message', frame({ setupComplete: {} }));
  await settle();
  assert.equal(capture.startCount, 1);
  assert.equal(raws.filter(({ message }) => message.type === 'microphone.stream').length, 1);
  capture.onChunk('AAAA');
  assert.equal(socket.sent.filter((message) => message.realtimeInput?.audio).length, 1, 'each chunk goes out once');
});

test('a frame that is not json is logged as it came and the session goes on', async () => {
  const { socket, raws, messages, errors } = await openTransport();
  socket.fire('open');
  socket.fire('message', { data: 'not json at all' });
  assert.deepEqual(raws.at(-1), { direction: 'server', message: { type: 'unparsable.message', data: 'not json at all' } });
  socket.fire('message', frame({ setupComplete: {} }));
  assert.deepEqual(messages, [{ setupComplete: {} }]);
  assert.deepEqual(errors, []);
});

test("a token request the browser cannot make is one readable error, with the browser's words in the log", async () => {
  const { errors, raws, socket, microphone } = await openTransport({
    server: {
      calls: [],
      fetchImpl: async () => {
        throw new TypeError('Load failed');
      },
    },
  });
  assert.deepEqual(errors, ['error.unreachable']);
  const failure = raws.find(({ message }) => message.type === 'http.failure');
  assert.deepEqual(failure, { direction: 'server', message: { type: 'http.failure', path: '/v1beta/auth_tokens', message: 'Load failed' } });
  assert.equal(socket.url, null);
  assert.equal(JSON.stringify(raws).includes(API_KEY), false);
  assert.equal(microphone.track.stopped, false, 'the session code closes the transport, which lets the microphone go');
});

test('go away while the model keeps talking resumes when the time left runs out', async () => {
  const { socket, sockets, clock } = await readySession();
  socket.fire('message', frame({ serverContent: { modelTurn: { parts: [] } } }));
  socket.fire('message', frame({ goAway: { timeLeft: '20s' } }));
  socket.fire('message', frame({ goAway: { timeLeft: '19s' } }));
  assert.equal(clock.timers.length, 1, 'a second warning does not start a second wait');
  clock.timers[0].callback();
  await settle();
  assert.equal(sockets.length, 2);
});

test('go away with no time given resumes without waiting for a number', async () => {
  const { socket, sockets, clock } = await readySession();
  socket.fire('message', frame({ serverContent: { modelTurn: { parts: [] } } }));
  socket.fire('message', frame({ goAway: {} }));
  assert.equal(clock.timers[0].delayMs, 0);
  assert.equal(sockets.length, 1);
});

test('a close with no reason reads as a lost connection, and its code stays in the event log', async () => {
  const { socket, errors, raws } = await openTransport();
  socket.fire('open');
  socket.fire('close', { code: 1011 });
  assert.deepEqual(errors, ['error.connectionLost']);
  assert.deepEqual(raws.at(-1), { direction: 'server', message: { type: 'websocket.close', code: 1011, reason: '' } });
});

test('a close reason that repeats the token is shown and logged without it', async () => {
  const { socket, errors, raws } = await openTransport();
  socket.fire('open');
  socket.fire('close', { code: 1008, reason: `Bad token ${ISSUED_TOKEN}` });
  assert.deepEqual(errors, ['WebSocket 1008: Bad token [REDACTED]']);
  assert.ok(!JSON.stringify(raws).includes(ISSUED_TOKEN));
});

test('stopping while a resume is buying a new token opens no new socket', async () => {
  const clock = { now: 0, timers: [] };
  let releaseToken = null;
  let tokenRequests = 0;
  const server = tokenServer(() => {
    tokenRequests += 1;
    if (tokenRequests === 1) return { status: 200, body: { name: ISSUED_TOKEN } };
    return new Promise((resolve) => {
      releaseToken = () => resolve({ status: 200, body: { name: ISSUED_TOKEN } });
    });
  });
  const { transport, socket, sockets, errors } = await readySession({ clock, server });
  clock.now = 26 * 60 * 1000;
  socket.fire('close', { code: 1006 });
  await settle();
  transport.close();
  releaseToken();
  await settle();
  assert.equal(sockets.length, 1);
  assert.deepEqual(errors, []);
});
