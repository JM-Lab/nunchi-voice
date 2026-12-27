import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLiveSessionConfig, openaiLiveAdapter } from '../src/adapters/openai-live.js';
import { openaiRealtimeAdapter } from '../src/adapters/openai-realtime.js';
import { microphoneConstraints, openMicrophone } from '../src/audio/microphone.js';
import { defaultSettings } from '../src/lib/fields.js';
import { maskSecret } from '../src/lib/secret.js';
import { createOpenAiWebRtcTransport } from '../src/transports/openai-webrtc.js';
import { createManualClock } from './helpers/manual-clock.js';

const OFFER_SDP = 'v=0 offer';
const ANSWER_SDP = 'v=0 answer';

function createFakeTrack() {
  return {
    enabled: true,
    stopped: false,
    stop() {
      this.stopped = true;
    },
  };
}

function createFakeChannel() {
  const listeners = {};
  return {
    label: null,
    readyState: 'connecting',
    sent: [],
    closed: false,
    addEventListener: (name, listener) => {
      listeners[name] = listener;
    },
    send(data) {
      this.sent.push(JSON.parse(data));
    },
    close() {
      this.closed = true;
    },
    fire(name, event = {}) {
      if (name === 'open') this.readyState = 'open';
      listeners[name]?.(event);
    },
  };
}

function createFakePeer({ iceGatheringState = 'complete' } = {}) {
  const listeners = {};
  const peer = {
    tracks: [],
    channel: null,
    localDescription: null,
    remoteDescription: null,
    closed: false,
    connectionState: 'new',
    iceGatheringState,
    addTrack: (track) => peer.tracks.push(track),
    addEventListener: (name, listener) => {
      listeners[name] = listener;
    },
    removeEventListener: (name) => {
      delete listeners[name];
    },
    listens: (name) => name in listeners,
    createDataChannel: (label) => {
      peer.channel = createFakeChannel();
      peer.channel.label = label;
      return peer.channel;
    },
    createOffer: async () => ({ type: 'offer', sdp: OFFER_SDP }),
    setLocalDescription: async (description) => {
      peer.localDescription = description;
    },
    setRemoteDescription: async (description) => {
      peer.remoteDescription = description;
    },
    close: () => {
      peer.closed = true;
    },
    fire: (name, event) => listeners[name]?.(event),
  };
  return peer;
}

function fakeResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
}

function setup({ adapter, responses, credential = { apiKey: 'sk-proj-abcdefghijklmnop' }, peer = createFakePeer(), clock }) {
  const requests = [];
  const raws = [];
  const messages = [];
  const errors = [];
  const tracks = [createFakeTrack()];
  const microphone = { getTracks: () => tracks };
  const remoteStreams = [];
  const transport = createOpenAiWebRtcTransport({
    signaling: adapter.webrtc,
    clock,
    createMediaStream: (tracks) => ({ madeFrom: tracks }),
    getCredential: async () => credential,
    openMicrophone: async () => microphone,
    onRemoteStream: (stream) => remoteStreams.push(stream),
    createPeerConnection: () => peer,
    fetchImpl: async (url, options) => {
      requests.push({ url, ...options });
      return responses.shift();
    },
  });
  const handlers = {
    onMessage: (message) => messages.push(message),
    onAudio: () => {},
    onRaw: (direction, message) => raws.push({ direction, message }),
    onError: (message) => errors.push(message),
  };
  return { transport, handlers, requests, raws, messages, errors, peer, tracks, remoteStreams };
}

test('realtime mints a client secret with the key, then sends the raw offer with the secret', async () => {
  const fixture = setup({
    adapter: openaiRealtimeAdapter,
    responses: [fakeResponse(200, { value: 'ek_1234567890abcdef', expires_at: 1 }), fakeResponse(201, ANSWER_SDP)],
  });
  const request = openaiRealtimeAdapter.openRequest(defaultSettings(openaiRealtimeAdapter.fields));
  await fixture.transport.open(request, fixture.handlers);
  const [secretRequest, callRequest] = fixture.requests;
  assert.equal(secretRequest.url, 'https://api.openai.com/v1/realtime/client_secrets');
  assert.equal(secretRequest.headers.Authorization, 'Bearer sk-proj-abcdefghijklmnop');
  assert.equal(JSON.parse(secretRequest.body).session.type, 'realtime');
  assert.equal(callRequest.url, 'https://api.openai.com/v1/realtime/calls');
  assert.equal(callRequest.headers.Authorization, 'Bearer ek_1234567890abcdef');
  assert.equal(callRequest.headers['Content-Type'], 'application/sdp');
  assert.equal(callRequest.body, OFFER_SDP);
  assert.deepEqual(fixture.peer.remoteDescription, { type: 'answer', sdp: ANSWER_SDP });
  assert.equal(fixture.peer.channel.label, 'oai-events');
  assert.equal(fixture.peer.tracks.length, 1, 'the microphone track is sent');
  assert.deepEqual(fixture.errors, []);
});

test('no key or client secret ever reaches the raw log', async () => {
  const fixture = setup({
    adapter: openaiRealtimeAdapter,
    responses: [fakeResponse(200, { value: 'ek_1234567890abcdef' }), fakeResponse(201, ANSWER_SDP)],
  });
  await fixture.transport.open(openaiRealtimeAdapter.openRequest(defaultSettings(openaiRealtimeAdapter.fields)), fixture.handlers);
  const logged = JSON.stringify(fixture.raws);
  assert.ok(!logged.includes('sk-proj-abcdefghijklmnop'));
  assert.ok(!logged.includes('ek_1234567890abcdef'));
  assert.ok(logged.includes('ek_123...cdef'));
  assert.deepEqual(
    fixture.raws.map((entry) => `${entry.direction} ${entry.message.type} ${entry.message.status ?? ''}`.trim()),
    ['client http.request', 'server http.response 200', 'client http.request', 'server http.response 201'],
  );
});

test('gpt-live uses the key once to create the session and takes the answer from transport.sdp', async () => {
  const fixture = setup({
    adapter: openaiLiveAdapter,
    responses: [fakeResponse(201, { session: { id: 'sess_1' }, transport: { type: 'webrtc', sdp: ANSWER_SDP } })],
  });
  const settings = defaultSettings(openaiLiveAdapter.fields);
  await fixture.transport.open(openaiLiveAdapter.openRequest(settings), fixture.handlers);
  assert.equal(fixture.requests.length, 1, 'the key is used for one request only');
  const [sessionRequest] = fixture.requests;
  assert.equal(sessionRequest.url, 'https://api.openai.com/v1/live/sessions');
  assert.equal(sessionRequest.headers.Authorization, 'Bearer sk-proj-abcdefghijklmnop');
  assert.equal(sessionRequest.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(sessionRequest.body), { session: buildLiveSessionConfig(settings), transport: { type: 'webrtc', sdp: OFFER_SDP } });
  assert.deepEqual(fixture.peer.remoteDescription, { type: 'answer', sdp: ANSWER_SDP });
  assert.ok(!JSON.stringify(fixture.raws).includes('sk-proj-abcdefghijklmnop'), 'the key is not in the log');
});

test('a plain text error and a missing answer from the live session are reported', async () => {
  const textError = setup({ adapter: openaiLiveAdapter, responses: [fakeResponse(400, 'bad sdp')] });
  await textError.transport.open(openaiLiveAdapter.openRequest(defaultSettings(openaiLiveAdapter.fields)), textError.handlers);
  assert.deepEqual(textError.errors, ['HTTP 400: bad sdp']);
  const noAnswer = setup({ adapter: openaiLiveAdapter, responses: [fakeResponse(201, { session: { id: 'x' } })] });
  await noAnswer.transport.open(openaiLiveAdapter.openRequest(defaultSettings(openaiLiveAdapter.fields)), noAnswer.handlers);
  assert.deepEqual(noAnswer.errors, ['error.noSdpAnswer']);
});

test('gpt-live hands the offer to the host server and never calls openai or sees a key', async () => {
  const offers = [];
  const fixture = setup({
    adapter: openaiLiveAdapter,
    credential: {
      exchangeSdp: async (offerSdp) => {
        offers.push(offerSdp);
        return ANSWER_SDP;
      },
    },
    responses: [],
  });
  await fixture.transport.open(openaiLiveAdapter.openRequest(defaultSettings(openaiLiveAdapter.fields)), fixture.handlers);
  assert.deepEqual(offers, [OFFER_SDP]);
  assert.deepEqual(fixture.requests, [], 'the browser makes no request to openai itself');
  assert.deepEqual(fixture.peer.remoteDescription, { type: 'answer', sdp: ANSWER_SDP });
  assert.deepEqual(
    fixture.raws.map((entry) => `${entry.direction} ${entry.message.type}`),
    ['client host.sdp_offer', 'server host.sdp_answer'],
  );
  assert.deepEqual(fixture.errors, []);
});

test('an error response becomes one readable error and the body is still logged', async () => {
  const fixture = setup({
    adapter: openaiRealtimeAdapter,
    responses: [fakeResponse(401, { error: { message: 'Incorrect API key provided' } })],
  });
  await fixture.transport.open(openaiRealtimeAdapter.openRequest(defaultSettings(openaiRealtimeAdapter.fields)), fixture.handlers);
  assert.deepEqual(fixture.errors, ['HTTP 401: Incorrect API key provided']);
  assert.equal(fixture.raws.at(-1).message.status, 401);
  assert.equal(fixture.peer.remoteDescription, null);
  assert.equal(fixture.requests.length, 1, 'without a client secret the call is never made with the key');
});

test('a failing host exchange and an empty answer are reported', async () => {
  const failing = setup({
    adapter: openaiLiveAdapter,
    credential: {
      exchangeSdp: async () => {
        throw new Error('server down');
      },
    },
    responses: [],
  });
  await failing.transport.open(openaiLiveAdapter.openRequest(defaultSettings(openaiLiveAdapter.fields)), failing.handlers);
  assert.deepEqual(failing.errors, ['error.hostSdpExchange']);
  const empty = setup({ adapter: openaiLiveAdapter, credential: { exchangeSdp: async () => '' }, responses: [] });
  await empty.transport.open(openaiLiveAdapter.openRequest(defaultSettings(openaiLiveAdapter.fields)), empty.handlers);
  assert.deepEqual(empty.errors, ['error.noSdpAnswer']);
});

test('realtime can also be connected through a host exchange, with no request from the browser', async () => {
  const fixture = setup({ adapter: openaiRealtimeAdapter, credential: { exchangeSdp: async () => ANSWER_SDP }, responses: [] });
  await fixture.transport.open(openaiRealtimeAdapter.openRequest(defaultSettings(openaiRealtimeAdapter.fields)), fixture.handlers);
  assert.deepEqual(fixture.errors, []);
  assert.deepEqual(fixture.requests, []);
  assert.deepEqual(fixture.peer.remoteDescription, { type: 'answer', sdp: ANSWER_SDP });
});

test('a microphone refusal is reported as an error', async () => {
  const transport = createOpenAiWebRtcTransport({
    signaling: openaiRealtimeAdapter.webrtc,
    getCredential: async () => ({ apiKey: 'sk-x' }),
    openMicrophone: async () => {
      throw new Error('Permission denied');
    },
    createPeerConnection: createFakePeer,
    fetchImpl: async () => assert.fail('no request without a microphone'),
  });
  const errors = [];
  await transport.open({ path: '/v1/realtime/client_secrets', body: {} }, { onRaw: () => {}, onMessage: () => {}, onError: (message) => errors.push(message) });
  assert.deepEqual(errors, ['Permission denied']);
});

test('events flow both ways on the data channel and sends wait for it to open', async () => {
  const fixture = setup({
    adapter: openaiRealtimeAdapter,
    responses: [fakeResponse(200, { value: 'ek_1234567890abcdef' }), fakeResponse(201, ANSWER_SDP)],
  });
  await fixture.transport.open(openaiRealtimeAdapter.openRequest(defaultSettings(openaiRealtimeAdapter.fields)), fixture.handlers);
  fixture.transport.send({ type: 'response.create' });
  assert.deepEqual(fixture.peer.channel.sent, []);
  fixture.peer.channel.fire('open');
  assert.deepEqual(fixture.peer.channel.sent, [{ type: 'response.create' }]);
  fixture.peer.channel.fire('message', { data: JSON.stringify({ type: 'session.created' }) });
  fixture.peer.channel.fire('message', { data: 'not json' });
  assert.deepEqual(fixture.messages, [{ type: 'session.created' }]);
  assert.equal(fixture.raws.at(-1).message.type, 'unparsable.message');
  fixture.peer.fire('track', { streams: ['remote-stream'] });
  assert.deepEqual(fixture.remoteStreams, ['remote-stream']);
  fixture.peer.fire('track', { streams: [], track: 'bare-track' });
  assert.deepEqual(fixture.remoteStreams.at(-1), { madeFrom: ['bare-track'] }, 'a track that comes without a stream still plays');
});

test('mute turns the microphone track off and close releases everything', async () => {
  const fixture = setup({
    adapter: openaiRealtimeAdapter,
    responses: [fakeResponse(200, { value: 'ek_1234567890abcdef' }), fakeResponse(201, ANSWER_SDP)],
  });
  await fixture.transport.open(openaiRealtimeAdapter.openRequest(defaultSettings(openaiRealtimeAdapter.fields)), fixture.handlers);
  fixture.transport.setMicrophoneMuted(true);
  assert.equal(fixture.tracks[0].enabled, false);
  fixture.transport.close();
  assert.equal(fixture.peer.closed, true);
  assert.equal(fixture.peer.channel.closed, true);
  assert.equal(fixture.tracks[0].stopped, true);
  assert.equal(fixture.transport.capabilities.serverTruncates, true);
});

test('secrets are masked to their ends', () => {
  assert.equal(maskSecret('ek_1234567890abcdef'), 'ek_123...cdef');
  assert.equal(maskSecret('short'), '***');
  assert.equal(maskSecret(undefined), '***');
});

test('the microphone is opened with the personal processing settings', async () => {
  const settings = { echoCancellation: true, noiseSuppression: false, autoGainControl: true };
  assert.deepEqual(microphoneConstraints(settings), { audio: settings });
  let asked = null;
  await openMicrophone(settings, {
    getUserMedia: async (constraints) => {
      asked = constraints;
      return 'stream';
    },
  });
  assert.deepEqual(asked, { audio: settings });
  await assert.rejects(openMicrophone(settings, undefined), /error.microphoneUnavailable/);
  const refusing = (name) => ({
    getUserMedia: async () => {
      throw Object.assign(new Error('browser words'), { name });
    },
  });
  await assert.rejects(openMicrophone(settings, refusing('NotAllowedError')), /error.microphoneDenied/);
  await assert.rejects(openMicrophone(settings, refusing('SecurityError')), /error.microphoneDenied/);
  await assert.rejects(openMicrophone(settings, refusing('NotFoundError')), /error.microphoneMissing/);
  await assert.rejects(openMicrophone(settings, refusing('NotReadableError')), /error.microphoneBusy/);
  await assert.rejects(openMicrophone(settings, refusing('OverconstrainedError')), /browser words/, "a failure with no sentence of ours keeps the browser's");
});

test('a realtime token from the host skips minting, connects with the token and sends the session as an update', async () => {
  const fixture = setup({
    adapter: openaiRealtimeAdapter,
    credential: { token: 'ek_hostminted12345678' },
    responses: [fakeResponse(201, ANSWER_SDP)],
  });
  const settings = { ...defaultSettings(openaiRealtimeAdapter.fields), instructions: 'Be brief.' };
  await fixture.transport.open(openaiRealtimeAdapter.openRequest(settings), fixture.handlers);
  assert.equal(fixture.requests.length, 1);
  assert.equal(fixture.requests[0].url, 'https://api.openai.com/v1/realtime/calls');
  assert.equal(fixture.requests[0].headers.Authorization, 'Bearer ek_hostminted12345678');
  fixture.peer.channel.fire('open');
  const [update] = fixture.peer.channel.sent;
  assert.equal(update.type, 'session.update');
  assert.equal(update.session.instructions, 'Be brief.');
  assert.equal(Object.hasOwn(update.session, 'model'), false, 'the model is fixed by the token');
  assert.ok(!JSON.stringify(fixture.raws).includes('ek_hostminted12345678'));
  assert.deepEqual(fixture.errors, []);
});

test('no credential is an error before any request', async () => {
  const empty = setup({ adapter: openaiRealtimeAdapter, credential: {}, responses: [] });
  await empty.transport.open(openaiRealtimeAdapter.openRequest(defaultSettings(openaiRealtimeAdapter.fields)), empty.handlers);
  assert.deepEqual(empty.errors, ['error.noCredential']);
  assert.deepEqual(empty.requests, []);
  assert.equal(empty.peer.tracks.length, 0, 'no microphone without a credential');
});

function realtimeFixture() {
  return setup({
    adapter: openaiRealtimeAdapter,
    responses: [fakeResponse(200, { value: 'ek_1234567890abcdef' }), fakeResponse(201, ANSWER_SDP)],
  });
}

const realtimeRequest = () => openaiRealtimeAdapter.openRequest(defaultSettings(openaiRealtimeAdapter.fields));

test('muting before the microphone arrives keeps its tracks muted', async () => {
  const fixture = realtimeFixture();
  fixture.transport.setMicrophoneMuted(true);
  await fixture.transport.open(realtimeRequest(), fixture.handlers);
  assert.equal(fixture.tracks[0].enabled, false);
  fixture.transport.setMicrophoneMuted(false);
  assert.equal(fixture.tracks[0].enabled, true);
});

test('a failed connection or a closed data channel is reported once, and not after close', async () => {
  const fixture = realtimeFixture();
  await fixture.transport.open(realtimeRequest(), fixture.handlers);
  fixture.peer.connectionState = 'disconnected';
  fixture.peer.fire('connectionstatechange');
  assert.deepEqual(fixture.errors, [], 'disconnected may recover');
  fixture.peer.connectionState = 'failed';
  fixture.peer.fire('connectionstatechange');
  fixture.peer.channel.fire('close');
  assert.deepEqual(fixture.errors, ['error.connectionLost']);

  const stopped = realtimeFixture();
  await stopped.transport.open(realtimeRequest(), stopped.handlers);
  stopped.transport.close();
  stopped.peer.channel.fire('close');
  assert.deepEqual(stopped.errors, []);
});

test('an error from the provider never repeats the key', async () => {
  const fixture = setup({
    adapter: openaiRealtimeAdapter,
    responses: [fakeResponse(401, { error: { message: 'Incorrect API key provided: sk-proj-abcdefghijklmnop.' } })],
  });
  await fixture.transport.open(realtimeRequest(), fixture.handlers);
  assert.deepEqual(fixture.errors, ['HTTP 401: Incorrect API key provided: ***.']);
  assert.ok(!JSON.stringify(fixture.raws).includes('sk-proj-abcdefghijklmnop'), 'the logged response body hides it too');
});

test('a failing message handler is not hidden as an unparsable message', async () => {
  const fixture = realtimeFixture();
  await fixture.transport.open(realtimeRequest(), {
    ...fixture.handlers,
    onMessage: () => {
      throw new Error('handler bug');
    },
  });
  assert.throws(() => fixture.peer.channel.fire('message', { data: '{"type":"session.created"}' }), /handler bug/);
  fixture.peer.channel.fire('message', { data: 'not json' });
  assert.deepEqual(
    fixture.raws.filter((entry) => entry.message.type === 'unparsable.message').map((entry) => entry.message.data),
    ['not json'],
  );
});

const liveRequest = () => openaiLiveAdapter.openRequest(defaultSettings(openaiLiveAdapter.fields));
const liveAnswer = () => fakeResponse(201, { session: { id: 'live_1' }, transport: { type: 'webrtc', sdp: ANSWER_SDP } });
const settled = () => new Promise((resolve) => setImmediate(resolve));

test('gpt-live waits for the network candidates and sends the offer that lists them', async () => {
  const peer = createFakePeer({ iceGatheringState: 'gathering' });
  const fixture = setup({ adapter: openaiLiveAdapter, responses: [liveAnswer()], peer, clock: createManualClock() });
  const opening = fixture.transport.open(liveRequest(), fixture.handlers);
  await settled();
  assert.deepEqual(fixture.requests, [], 'nothing is sent while candidates are still being gathered');
  peer.fire('icegatheringstatechange');
  await settled();
  assert.deepEqual(fixture.requests, [], 'a change that is not the end does not count');
  peer.localDescription = { type: 'offer', sdp: 'v=0 offer with candidates' };
  peer.iceGatheringState = 'complete';
  peer.fire('icegatheringstatechange');
  await opening;
  assert.equal(JSON.parse(fixture.requests[0].body).transport.sdp, 'v=0 offer with candidates');
  assert.equal(peer.listens('icegatheringstatechange'), false, 'the listener is removed');
  assert.deepEqual(fixture.errors, []);
});

test('gpt-live gives up when the candidates never finish', async () => {
  const clock = createManualClock();
  const peer = createFakePeer({ iceGatheringState: 'gathering' });
  const fixture = setup({ adapter: openaiLiveAdapter, responses: [], peer, clock });
  const opening = fixture.transport.open(liveRequest(), fixture.handlers);
  await settled();
  clock.advance(9999);
  await settled();
  assert.deepEqual(fixture.errors, []);
  clock.advance(1);
  await opening;
  assert.deepEqual(fixture.errors, ['error.iceTimeout']);
  assert.deepEqual(fixture.requests, []);
  assert.equal(peer.listens('icegatheringstatechange'), false);
});

test('realtime sends the offer at once, as its guide does, even while candidates are gathered', async () => {
  const peer = createFakePeer({ iceGatheringState: 'gathering' });
  const fixture = setup({
    adapter: openaiRealtimeAdapter,
    responses: [fakeResponse(200, { value: 'ek_1234567890abcdef' }), fakeResponse(201, ANSWER_SDP)],
    peer,
  });
  await fixture.transport.open(realtimeRequest(), fixture.handlers);
  assert.equal(fixture.requests[1].body, OFFER_SDP);
  assert.deepEqual(fixture.errors, []);
});

test('closing while the offer is being prepared or exchanged connects nothing', async () => {
  const gathering = createFakePeer({ iceGatheringState: 'gathering' });
  const early = setup({ adapter: openaiLiveAdapter, responses: [liveAnswer()], peer: gathering, clock: createManualClock() });
  const opening = early.transport.open(liveRequest(), early.handlers);
  await settled();
  early.transport.close();
  gathering.iceGatheringState = 'complete';
  gathering.fire('icegatheringstatechange');
  await opening;
  assert.deepEqual(early.requests, [], 'a closed transport does not create a session');
  const late = setup({ adapter: openaiLiveAdapter, responses: [] });
  let answer = null;
  const pending = createOpenAiWebRtcTransport({
    signaling: openaiLiveAdapter.webrtc,
    getCredential: async () => ({ apiKey: 'sk-proj-abcdefghijklmnop' }),
    openMicrophone: async () => ({ getTracks: () => [] }),
    createPeerConnection: () => late.peer,
    fetchImpl: () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  });
  const exchanging = pending.open(liveRequest(), late.handlers);
  await settled();
  pending.close();
  answer(liveAnswer());
  await exchanging;
  assert.equal(late.peer.remoteDescription, null);
  assert.deepEqual(late.errors, []);
});

test('closing drops the request in flight and never sends the one after it', async () => {
  const requests = [];
  let deliver = null;
  const transport = createOpenAiWebRtcTransport({
    signaling: openaiRealtimeAdapter.webrtc,
    getCredential: async () => ({ apiKey: 'sk-proj-abcdefghijklmnop' }),
    openMicrophone: async () => ({ getTracks: () => [] }),
    createPeerConnection: () => createFakePeer(),
    fetchImpl: (url, options) => {
      requests.push({ url, droppedAtOnce: options.signal.aborted, signal: options.signal });
      return new Promise((resolve) => {
        deliver = resolve;
      });
    },
  });
  const errors = [];
  const opening = transport.open(realtimeRequest(), { onRaw: () => {}, onMessage: () => {}, onError: (message) => errors.push(message) });
  await settled();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].signal.aborted, false);
  deliver(fakeResponse(200, { value: 'ek_1234567890abcdef' }));
  transport.close();
  await settled();
  assert.equal(requests[0].signal.aborted, true, 'the browser is told to drop the request');
  assert.deepEqual(
    requests.slice(1).map((request) => request.droppedAtOnce),
    [true],
    'the offer is refused before it leaves the browser',
  );
  deliver(fakeResponse(201, ANSWER_SDP));
  await opening;
  assert.deepEqual(errors, [], 'closing is not an error');
});

test('closing while the network candidates are gathered stops waiting for them', async () => {
  const clock = createManualClock();
  const peer = createFakePeer({ iceGatheringState: 'gathering' });
  const fixture = setup({ adapter: openaiLiveAdapter, responses: [], peer, clock });
  const opening = fixture.transport.open(liveRequest(), fixture.handlers);
  await settled();
  assert.equal(clock.pendingCount(), 1);
  fixture.transport.close();
  await opening;
  assert.equal(clock.pendingCount(), 0, 'the timeout is gone with the session');
  assert.equal(peer.listens('icegatheringstatechange'), false);
  assert.deepEqual(fixture.requests, []);
  assert.deepEqual(fixture.errors, []);
});

test('closing while the microphone is still opening stops its tracks', async () => {
  const track = createFakeTrack();
  let grant = null;
  const transport = createOpenAiWebRtcTransport({
    signaling: openaiRealtimeAdapter.webrtc,
    getCredential: async () => ({ apiKey: 'sk-x' }),
    openMicrophone: () =>
      new Promise((resolve) => {
        grant = resolve;
      }),
    createPeerConnection: () => assert.fail('no connection after close'),
    fetchImpl: async () => assert.fail('no request after close'),
  });
  const opening = transport.open(realtimeRequest(), { onRaw: () => {}, onMessage: () => {}, onError: () => assert.fail('closing is not an error') });
  await settled();
  transport.close();
  grant({ getTracks: () => [track] });
  await opening;
  assert.equal(track.stopped, true);
});

test('closing before the credential arrives opens no microphone', async () => {
  let give = null;
  const transport = createOpenAiWebRtcTransport({
    signaling: openaiRealtimeAdapter.webrtc,
    getCredential: () =>
      new Promise((resolve) => {
        give = resolve;
      }),
    openMicrophone: async () => assert.fail('no microphone after close'),
  });
  const opening = transport.open(realtimeRequest(), { onRaw: () => {}, onMessage: () => {}, onError: () => assert.fail('closing is not an error') });
  transport.close();
  give({ apiKey: 'sk-x' });
  await opening;
});
