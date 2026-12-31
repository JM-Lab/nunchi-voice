import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeBrowser, settle } from './helpers/fake-browser.js';
import { METRIC, OPENAI_KEY, mountForTest, secretsIn } from './helpers/playground-harness.js';

const browser = installFakeBrowser();
const { mountPlayground } = await import('../src/nunchi-voice.js');
const ANSWER_SDP = 'v=0 fake answer from the live server';
const LIVE_MODEL = 'gpt-live-1.2';
const TURN_SETTLE_MS = 1900;

browser.route('/v1/live/sessions', ({ options }) =>
  options.headers.Authorization === `Bearer ${OPENAI_KEY}`
    ? { status: 201, body: { id: 'live_sess_1', object: 'live.session', transport: { type: 'webrtc', sdp: ANSWER_SDP } } }
    : { status: 401, body: { error: { message: 'Incorrect API key provided.' } } },
);

function mountLive(options = {}) {
  return mountForTest(browser, mountPlayground, { initial: { platformId: 'openai', model: LIVE_MODEL }, ...options });
}

async function startLive(options = {}, started = { type: 'session.started', session: { id: 'live_sess_1', model: LIVE_MODEL } }) {
  const page = mountLive(options);
  page.pressSession();
  if (page.part('key-dialog').open) page.typeKey(OPENAI_KEY);
  await settle(5);
  const peer = browser.peers.at(-1);
  peer.channel.accept();
  peer.sendRemoteTrack();
  peer.channel.deliver(started);
  return { page, peer, channel: peer.channel };
}

function callerSays(channel, words) {
  for (const delta of words) channel.deliver({ type: 'session.input_transcript.delta', delta });
}

function modelSays(channel, words) {
  for (const delta of words) channel.deliver({ type: 'session.output_transcript.delta', delta });
}

function serverCloses(channel, reason, usage = { seconds: 42, paused_seconds: 0 }) {
  channel.deliver({ type: 'session.closed', reason, usage });
}

test('a typed key creates the session with the offer inside, and the conversation is built from transcript pieces', async () => {
  const { page, peer, channel } = await startLive();
  const request = browser.requests.at(-1);
  assert.equal(request.url, 'https://api.openai.com/v1/live/sessions');
  assert.equal(request.headers.Authorization, `Bearer ${OPENAI_KEY}`);
  assert.equal(request.headers['Content-Type'], 'application/json');
  const body = JSON.parse(request.body);
  assert.deepEqual(body.transport, { type: 'webrtc', sdp: 'v=0 fake offer' });
  assert.equal(body.session.model, LIVE_MODEL);
  assert.deepEqual(body.session.audio, { output: { voice: page.playground.getSettings().settings.voice } });
  assert.equal('speech_eagerness' in body.session, false, 'the default eagerness is left to the server');
  assert.deepEqual(peer.remoteDescription, { type: 'answer', sdp: ANSWER_SDP });
  assert.equal(page.sessionState(), 'ready');

  callerSays(channel, ['Is the ', 'store open?']);
  modelSays(channel, ['Yes, ', 'until nine.']);
  assert.deepEqual(page.bubbleTexts('user'), ['Is the store open?']);
  assert.deepEqual(page.bubbleTexts('bot'), ['Yes, until nine.']);
  callerSays(channel, [' Today?']);
  assert.deepEqual(page.bubbleTexts('user'), ['Is the store open? Today?'], 'a transcript that trails the answer still belongs to the same turn');
  await settle(TURN_SETTLE_MS);
  callerSays(channel, ['Thanks']);
  assert.deepEqual(page.bubbleTexts('user'), ['Is the store open? Today?', 'Thanks'], 'speech after a quiet moment starts a new turn');
  channel.deliver({ type: 'session.usage.updated', usage: { seconds: 30, paused_seconds: 0 }, context_window: { usage_ratio: 0.25 } });
  assert.equal(page.metric(METRIC.contextRatio), '25%');
  assert.equal(page.metric(METRIC.cost), '$0.0250', 'thirty seconds at five cents a minute');
  assert.equal(page.metric(METRIC.botTurns), '1');
  assert.equal(page.part('session-cost').textContent, 'Cost estimate $0.0250', 'the running cost is beside the model');
  const [running] = await page.storedUsage();
  assert.deepEqual([running.model, running.usage.seconds, running.dollars], ['gpt-live-1.2', 30, 0.025], 'the ledger does not wait for the end');

  page.pressSession();
  assert.equal(page.sessionState(), 'closing');
  assert.equal(page.part('session-state').textContent, 'Ending');
  assert.deepEqual(channel.sentTypes(), ['session.close']);
  assert.equal(browser.microphones.at(-1).enabled, false, 'nothing more is heard while the session ends');
  assert.equal(page.isRunning(), true);
  serverCloses(channel, 'close_requested');
  assert.equal(page.sessionState(), 'closed');
  assert.equal(page.isRunning(), false);
  assert.equal(peer.closed, true);
  assert.equal(page.metric(METRIC.cost), '$0.0350', 'the final usage is counted');
  assert.equal(page.part('session-cost').hidden, true);
  assert.deepEqual(page.notes(), [], 'a close the user asked for is not a disconnect');
  const [record] = await page.storedRecords();
  const [spent, ...others] = await page.storedUsage();
  assert.deepEqual([spent.startedAt, spent.dollars, others.length], [record.startedAt, record.cost, 0]);
  assert.equal(JSON.stringify(spent).includes('store open'), false, 'the ledger holds no words of the conversation');
  assert.equal(record.adapterId, 'openai-live');
  assert.deepEqual(
    record.turns.map((turn) => [turn.role, turn.text]),
    [
      ['user', 'Is the store open? Today?'],
      ['bot', 'Yes, until nine.'],
      ['user', 'Thanks'],
    ],
  );
  assert.deepEqual(secretsIn(await page.everythingKept()), []);
});

test('a session that was billed without a word is saved with its cost', async () => {
  const { page, channel } = await startLive();
  channel.deliver({ type: 'session.usage.updated', usage: { seconds: 30, paused_seconds: 0 } });
  page.pressSession();
  serverCloses(channel, 'close_requested', { seconds: 30, paused_seconds: 0 });
  const [record] = await page.storedRecords();
  assert.deepEqual([record.turns, record.notes, record.cost], [[], [], 0.025]);
});

test('the offer waits until the browser has gathered its network paths, and carries them', async () => {
  browser.gatherIceSlowly();
  const page = mountLive();
  const before = browser.requests.length;
  page.pressSession();
  page.typeKey(OPENAI_KEY);
  await settle(5);
  const peer = browser.peers.at(-1);
  assert.equal(browser.requests.length, before, 'nothing is sent while paths are being gathered');
  assert.equal(page.sessionState(), 'connecting');
  peer.finishGathering('v=0 fake offer with candidates');
  await settle(5);
  assert.equal(JSON.parse(browser.requests.at(-1).body).transport.sdp, 'v=0 fake offer with candidates');
  page.pressSession();
  assert.equal(page.isRunning(), false, 'a session that never got ready ends at once');
});

test('a second press while ending does not wait for the server', async () => {
  const { page, peer, channel } = await startLive();
  callerSays(channel, ['Hello']);
  page.pressSession();
  assert.equal(page.sessionState(), 'closing');
  assert.equal(page.sessionButton(), 'Stop');
  page.pressSession();
  assert.equal(page.sessionState(), 'closed');
  assert.equal(peer.closed, true);
  assert.equal((await page.storedRecords()).length, 1);
});

test('typed text is handed to the model as a thought to answer aloud', async () => {
  const { page, channel } = await startLive();
  page.say('What is "nunchi"?');
  assert.deepEqual(channel.sent, [
    { type: 'session.thinking.append', delegation_id: null, content: 'The caller typed "What is \\"nunchi\\"?". Reply aloud now.' },
  ]);
  assert.deepEqual(page.bubbleTexts('user'), ['What is "nunchi"?']);
  modelSays(channel, ['It means reading the room.']);
  assert.deepEqual(page.bubbleTexts('bot'), ['It means reading the room.']);
  page.pressSession();
  page.pressSession();
});

test('standby settings go into the request, and the screen follows pause and wake', async () => {
  const page = mountLive();
  page.field('field-standby').dispatch('change', { target: { checked: true } });
  page.choose('field-idleTimeoutS', '20');
  page.choose('field-speechEagerness', 'high');
  page.pressSession();
  page.typeKey(OPENAI_KEY);
  await settle(5);
  const session = JSON.parse(browser.requests.at(-1).body).session;
  assert.deepEqual(session.wake_policy, { type: 'speech' });
  assert.equal(session.idle_timeout_s, 20);
  assert.equal(session.speech_eagerness, 'high');
  const { channel } = browser.peers.at(-1);
  channel.accept();
  channel.deliver({ type: 'session.started', session: { id: 'live_sess_2', wake_policy: { type: 'speech' } } });
  const standbyNote = 'On standby. Say something to wake the model.';
  assert.deepEqual(page.notes(), [standbyNote]);
  channel.deliver({ type: 'session.resumed' });
  assert.deepEqual(page.notes(), []);
  callerSays(channel, ['Wake up']);
  modelSays(channel, ['I am here.']);
  channel.deliver({ type: 'session.paused' });
  assert.deepEqual(page.notes(), [standbyNote]);
  channel.deliver({ type: 'session.usage.updated', usage: { seconds: 120, paused_seconds: 60 } });
  assert.equal(page.metric(METRIC.cost), '$0.0700', 'a minute awake and a minute on standby');
  callerSays(channel, ['Again']);
  assert.deepEqual(page.notes(), [], 'speech ends standby even without a resumed event');
  page.pressSession();
  page.pressSession();
});

test('the prices of the host are the ones a session is counted with', async () => {
  const { page, channel } = await startLive({ catalog: { prices: { [LIVE_MODEL]: { activePerMinute: 2 } } } });
  channel.deliver({ type: 'session.usage.updated', usage: { seconds: 30 } });
  assert.equal(page.metric(METRIC.cost), '$1.0000');
  page.pressSession();
  page.pressSession();
});

test('a task the model hands to a backend is declined, said on the screen, and the session goes on', async () => {
  const { page, channel } = await startLive();
  channel.deliver({ type: 'session.delegation.created', delegation: { id: 'dlg_1', target: 'client', instructions: 'Look up the order.' } });
  assert.deepEqual(channel.sentTypes(), ['session.commentary.append']);
  assert.equal(channel.sent[0].delegation_id, 'dlg_1');
  assert.deepEqual(page.notes(), ['The model handed over a task, but this version has no tools or backend to run it. The model was told to carry on talking.']);
  channel.deliver({ type: 'session.delegation.created', delegation: { id: 'dlg_2', target: 'responses' } });
  assert.equal(channel.sent.length, 1, 'a task the server runs itself needs no answer');
  assert.equal(page.sessionState(), 'ready');
  page.pressSession();
  page.pressSession();
});

test('a session the server ends says why, and the screen ends with it', async () => {
  const reasons = [
    ['expired', 'The session reached its time limit and was closed. Start again for a new session.'],
    ['content', 'A safety filter ended the session.'],
    ['server_error', 'The server closed the connection.'],
  ];
  for (const [reason, note] of reasons) {
    const { page, peer, channel } = await startLive();
    callerSays(channel, ['Hello']);
    serverCloses(channel, reason);
    assert.deepEqual(page.notes(), [note], reason);
    assert.equal(page.sessionState(), 'closed', reason);
    assert.equal(page.isRunning(), false, reason);
    assert.equal(page.sessionButton(), 'Start', reason);
    assert.equal(peer.closed, true, reason);
    assert.equal((await page.storedRecords()).length, 1, reason);
  }
});

test('an error event shows its message, and a refused key is one readable error', async () => {
  const { page, channel } = await startLive();
  channel.deliver({ type: 'error', error: { type: 'invalid_request_error', message: 'Unknown event type.' } });
  assert.deepEqual(page.notes(), ['Error: Unknown event type.']);
  assert.equal(page.sessionState(), 'ready');
  const [savedAtOnce] = await page.storedRecords();
  assert.deepEqual(savedAtOnce.notes, ['Unknown event type.'], 'an error is kept before the session ends');
  page.pressSession();
  page.pressSession();
  const refused = mountLive();
  refused.pressSession();
  refused.typeKey('sk-wrong-key-for-this-test-000000');
  await settle(5);
  assert.equal(refused.sessionState(), 'failed');
  assert.deepEqual(refused.notes(), ['Error: HTTP 401: Incorrect API key provided.']);
  assert.equal(refused.isRunning(), false);
});

test("a request the browser is not allowed to make is explained, with the browser's own words in the log", async () => {
  const restore = browser.route('/v1/live/sessions', () => {
    throw new TypeError('Failed to fetch');
  });
  const page = mountLive();
  page.pressSession();
  page.typeKey(OPENAI_KEY);
  await settle(5);
  restore();
  assert.equal(page.sessionState(), 'failed');
  assert.equal(page.notes().length, 1);
  assert.match(page.notes()[0], /^Error: The browser could not reach the provider\. Check the key first.*CORS/);
  assert.ok(page.logTypes().includes('http.failure'));
  assert.equal(browser.microphones.at(-1).stopped, true);
  assert.equal(browser.peers.at(-1).closed, true);
  assert.deepEqual(secretsIn(await page.everythingKept()), []);
});

test('an answer without a connection description is a readable error', async () => {
  const restore = browser.route('/v1/live/sessions', () => ({ status: 201, body: { id: 'live_sess_3' } }));
  const page = mountLive();
  page.pressSession();
  page.typeKey(OPENAI_KEY);
  await settle(5);
  restore();
  assert.deepEqual(page.notes(), ['Error: The provider did not return a connection answer.']);
  assert.equal(page.sessionState(), 'failed');
});

test('the host can keep the key on its server and trade the offer for the browser', async () => {
  const before = browser.requests.length;
  const seen = [];
  const { page, peer } = await startLive({
    credentials: {
      openai: (request) => ({
        exchangeSdp: async (offerSdp) => {
          seen.push({ offerSdp, session: request.sessionRequest.body.session });
          return ANSWER_SDP;
        },
      }),
    },
  });
  assert.equal(browser.requests.length, before, 'the browser never calls openai itself');
  assert.equal(seen[0].offerSdp, 'v=0 fake offer');
  assert.equal(seen[0].session.model, LIVE_MODEL);
  assert.deepEqual(peer.remoteDescription, { type: 'answer', sdp: ANSWER_SDP });
  assert.equal(page.sessionState(), 'ready');
  page.pressSession();
  page.pressSession();
});

test('a short-lived token cannot open this engine, and the page says so without showing it', async () => {
  const page = mountLive({ credentials: { openai: { token: 'ek_token_that_live_cannot_use' } } });
  page.pressSession();
  await settle(5);
  assert.equal(page.isRunning(), false);
  assert.equal(page.sessionState(), 'failed');
  assert.deepEqual(page.notes(), ['Error: This engine cannot connect with the kind of key or token it was given.']);
  assert.equal((await page.everythingKept()).includes('ek_token_that_live_cannot_use'), false);
});
