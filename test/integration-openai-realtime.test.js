import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeBrowser, settle } from './helpers/fake-browser.js';
import { METRIC, OPENAI_KEY, mountForTest, secretsIn } from './helpers/playground-harness.js';

const browser = installFakeBrowser();
const { mountPlayground } = await import('../src/nunchi-voice.js');
const CLIENT_SECRET = 'ek_integration_client_secret_0123456789';
const ANSWER_SDP = 'v=0 fake answer from the realtime server';
const USAGE = {
  input_token_details: { audio_tokens: 500, text_tokens: 100, cached_tokens: 0, cached_tokens_details: { audio_tokens: 0, text_tokens: 0 } },
  output_token_details: { audio_tokens: 800, text_tokens: 50 },
};

browser.route('/v1/realtime/client_secrets', ({ options }) =>
  options.headers.Authorization === `Bearer ${OPENAI_KEY}`
    ? { status: 200, body: { value: CLIENT_SECRET, expires_at: 1790000000 } }
    : { status: 401, body: { error: { message: `Incorrect API key provided: ${options.headers.Authorization}` } } },
);
browser.route('/v1/realtime/calls', ({ options }) =>
  options.headers.Authorization === `Bearer ${CLIENT_SECRET}`
    ? { status: 201, body: ANSWER_SDP }
    : { status: 401, body: { error: { message: 'Invalid client secret' } } },
);

async function startRealtime(options = {}) {
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'openai', model: 'gpt-realtime-2.1' }, ...options });
  page.pressSession();
  if (page.part('key-dialog').open) page.typeKey(OPENAI_KEY);
  await settle(5);
  const peer = browser.peers.at(-1);
  peer.channel.accept();
  peer.sendRemoteTrack();
  peer.channel.deliver({ type: 'session.created', session: { id: 'sess_1', model: 'gpt-realtime-2.1' } });
  return { page, peer, channel: peer.channel };
}

function callerSpeaks(channel, itemId, transcript) {
  channel.deliver({ type: 'input_audio_buffer.speech_started', item_id: itemId, audio_start_ms: 100 });
  channel.deliver({ type: 'input_audio_buffer.speech_stopped', item_id: itemId, audio_end_ms: 900 });
  channel.deliver({ type: 'conversation.item.input_audio_transcription.delta', item_id: itemId, delta: transcript.slice(0, 3) });
  channel.deliver({ type: 'conversation.item.input_audio_transcription.completed', item_id: itemId, transcript });
}

function modelStarts(channel, responseId, firstWords) {
  channel.deliver({ type: 'output_audio_buffer.started', response_id: responseId });
  channel.deliver({ type: 'response.output_audio_transcript.delta', response_id: responseId, item_id: `item_${responseId}`, delta: firstWords });
}

function modelFinishes(channel, responseId, transcript, status = 'completed') {
  channel.deliver({ type: 'response.output_audio_transcript.done', response_id: responseId, transcript });
  channel.deliver({ type: 'output_audio_buffer.stopped', response_id: responseId });
  channel.deliver({ type: 'response.done', response: { id: responseId, status, usage: USAGE } });
}

test('a typed key mints a client secret, connects over webrtc and holds a whole conversation', async () => {
  const { page, peer, channel } = await startRealtime();
  const [secretRequest, callRequest] = browser.requests.slice(-2);
  assert.equal(secretRequest.url, 'https://api.openai.com/v1/realtime/client_secrets');
  assert.equal(secretRequest.headers.Authorization, `Bearer ${OPENAI_KEY}`);
  assert.equal(JSON.parse(secretRequest.body).session.model, 'gpt-realtime-2.1');
  assert.equal(JSON.parse(secretRequest.body).session.audio.input.transcription.model, 'gpt-transcribe');
  assert.equal(callRequest.url, 'https://api.openai.com/v1/realtime/calls');
  assert.equal(callRequest.headers.Authorization, `Bearer ${CLIENT_SECRET}`, 'the key is not used for the call itself');
  assert.equal(callRequest.headers['Content-Type'], 'application/sdp');
  assert.equal(callRequest.body, 'v=0 fake offer');
  assert.deepEqual(peer.remoteDescription, { type: 'answer', sdp: ANSWER_SDP });
  assert.equal(peer.tracks.length, 1, 'the microphone track is on the connection');
  assert.equal(page.sessionState(), 'ready');
  assert.equal(page.idleHint(), 'Listening. Say something, or type below.');

  callerSpeaks(channel, 'item_1', 'What time is it?');
  modelStarts(channel, 'resp_1', 'It is ');
  assert.deepEqual(page.bubbleTexts('user'), ['What time is it?']);
  assert.deepEqual(page.bubbleTexts('bot'), ['It is ']);
  modelFinishes(channel, 'resp_1', "It is three o'clock.");
  assert.deepEqual(page.bubbleTexts('bot'), ["It is three o'clock."]);
  assert.equal(page.metric(METRIC.botTurns), '1');
  assert.match(page.metric(METRIC.lastLatency), /s$/);
  assert.match(page.metric(METRIC.cost), /^\$0\.0/);
  assert.ok(
    page.tags().some((tag) => tag.startsWith('reply ')),
    'the reply delay is on the bubble',
  );

  await settle(30);
  page.pressSession();
  assert.equal(page.sessionState(), 'closed');
  assert.equal(page.sessionButton(), 'Start');
  assert.equal(peer.closed, true);
  assert.equal(browser.microphones.at(-1).stopped, true, 'the microphone is let go');
  const [record] = await page.storedRecords();
  const [spent] = await page.storedUsage();
  assert.equal(Math.round(spent.sessionSeconds * 1000), record.durationMs, 'the ledger holds the whole session, also after the last usage');
  assert.equal(record.adapterId, 'openai-realtime');
  assert.equal(record.connectionMode, 'live');
  assert.deepEqual(
    record.turns.map((turn) => [turn.role, turn.text]),
    [
      ['user', 'What time is it?'],
      ['bot', "It is three o'clock."],
    ],
  );
  assert.equal(page.fromHost.ended.length, 1);
});

test('neither the key nor the client secret is kept anywhere but the session storage', async () => {
  const { page } = await startRealtime();
  page.pressSession();
  assert.equal(page.sessionStorage.getItem('nunchi-voice.key.openai'), OPENAI_KEY, 'the typed key lives for this tab only');
  assert.equal(page.localStorage.getItem('nunchi-voice.key.openai'), null);
  const kept = await page.everythingKept();
  assert.deepEqual(secretsIn(kept), []);
  assert.equal(kept.includes(CLIENT_SECRET), false);
  assert.ok(page.logTypes().includes('http.request'), 'the requests are logged without their secrets');
  assert.equal(JSON.stringify(page.playground.getSettings()).includes(OPENAI_KEY), false);
});

test('typed text becomes a user message and asks for a response', async () => {
  const { page, channel } = await startRealtime();
  page.say('Tell me a joke');
  assert.deepEqual(channel.sentTypes(), ['conversation.item.create', 'response.create']);
  assert.deepEqual(channel.sent[0].item.content, [{ type: 'input_text', text: 'Tell me a joke' }]);
  assert.deepEqual(page.bubbleTexts('user'), ['Tell me a joke']);
  modelStarts(channel, 'resp_typed', 'Why did');
  modelFinishes(channel, 'resp_typed', 'Why did the chicken cross the road?');
  assert.deepEqual(page.bubbleTexts('bot'), ['Why did the chicken cross the road?']);
  page.pressSession();
});

test('text typed over an answer cuts it and is answered in a bubble of its own', async () => {
  const { page, channel } = await startRealtime();
  callerSpeaks(channel, 'item_1', 'Tell me a long story');
  channel.deliver({ type: 'response.created', response: { id: 'resp_1' } });
  modelStarts(channel, 'resp_1', 'Once upon a time');
  page.say('Just say pong');
  assert.deepEqual(channel.sentTypes(), ['response.cancel', 'output_audio_buffer.clear', 'conversation.item.create']);
  channel.deliver({ type: 'output_audio_buffer.cleared', response_id: 'resp_1' });
  channel.deliver({ type: 'response.done', response: { id: 'resp_1', status: 'cancelled', usage: USAGE } });
  assert.equal(channel.sentTypes().at(-1), 'response.create');
  channel.deliver({ type: 'response.created', response: { id: 'resp_2' } });
  modelStarts(channel, 'resp_2', 'Po');
  modelFinishes(channel, 'resp_2', 'Pong');
  assert.deepEqual(page.bubbleTexts('bot'), ['Once upon a time', 'Pong']);
  assert.deepEqual(page.bubbleTexts('user'), ['Tell me a long story', 'Just say pong']);
  assert.ok(page.tags().includes('interrupted'));
  page.pressSession();
});

test('speech over an answer marks it interrupted, and the server does the cutting', async () => {
  const { page, channel } = await startRealtime();
  callerSpeaks(channel, 'item_1', 'Tell me a long story');
  modelStarts(channel, 'resp_1', 'Once upon a time');
  channel.deliver({ type: 'input_audio_buffer.speech_started', item_id: 'item_2', audio_start_ms: 4000 });
  channel.deliver({ type: 'output_audio_buffer.cleared', response_id: 'resp_1' });
  assert.ok(page.tags().includes('interrupted'));
  assert.equal(page.metric(METRIC.interruptions), '1');
  assert.deepEqual(channel.sentTypes(), [], 'over webrtc the server truncates, so the client sends nothing');
  channel.deliver({ type: 'response.done', response: { id: 'resp_1', status: 'cancelled', usage: USAGE } });
  assert.deepEqual(page.bubbleTexts('bot'), ['Once upon a time'], 'what was said stays');
  page.pressSession();
  assert.equal((await page.storedRecords())[0].turns.find((turn) => turn.role === 'bot').interrupted, true);
});

test('an answer that goes on under speech, with interruptions off, is not marked', async () => {
  const { page, channel } = await startRealtime();
  channel.deliver({ type: 'response.created', response: { id: 'resp_1' } });
  modelStarts(channel, 'resp_1', 'Once upon a time');
  channel.deliver({ type: 'input_audio_buffer.speech_started', item_id: 'item_2', audio_start_ms: 4000 });
  channel.deliver({ type: 'output_audio_buffer.cleared', response_id: 'resp_1' });
  channel.deliver({ type: 'response.output_audio_transcript.done', response_id: 'resp_1', transcript: 'Once upon a time there was a lighthouse.' });
  channel.deliver({ type: 'response.done', response: { id: 'resp_1', status: 'completed', usage: USAGE } });
  assert.equal(page.tags().includes('interrupted'), false);
  assert.equal(page.metric(METRIC.interruptions), '0');
  page.pressSession();
});

test('settings that can change live are sent as an update without the model or the voice, and the rest ask for a new session', async () => {
  const { page, channel } = await startRealtime();
  page.field('field-instructions').dispatch('input', { target: { value: 'Answer in one word.' } });
  const applyButton = () =>
    page
      .part('settings')
      .querySelectorAll('button')
      .find((button) => button.textContent === 'Apply to session');
  applyButton().dispatch('click');
  const [update] = channel.sent;
  assert.equal(update.type, 'session.update');
  assert.equal(update.session.instructions, 'Answer in one word.');
  assert.equal('model' in update.session, false);
  assert.equal('voice' in update.session.audio.output, false);
  assert.ok(page.part('settings').querySelector('.apply-row').textContent.includes('Applied to the running session.'));
  page.choose('field-voice', 'cedar');
  applyButton().dispatch('click');
  assert.equal(channel.sent.length, 1, 'nothing is sent for a setting that needs a new session');
  assert.ok(page.part('settings').querySelector('.apply-row').textContent.includes('Applies from the next session: Voice'));
  page.pressSession();
  assert.equal(page.part('settings').querySelector('.apply-row'), null, 'the apply row goes away with the session');
});

test('a failed response and a failed transcription show their reasons and the session goes on', async () => {
  const { page, channel } = await startRealtime();
  channel.deliver({ type: 'conversation.item.input_audio_transcription.failed', item_id: 'item_1', error: { message: 'Audio could not be transcribed.' } });
  channel.deliver({ type: 'response.done', response: { id: 'resp_1', status: 'failed', status_details: { error: { message: 'The server had an error.' } } } });
  assert.deepEqual(page.notes(), ['Error: Audio could not be transcribed.', 'Error: The server had an error.']);
  assert.equal(page.sessionState(), 'ready');
  assert.equal(page.isRunning(), true);
  page.pressSession();
  assert.deepEqual((await page.storedRecords())[0].notes, ['Audio could not be transcribed.', 'The server had an error.']);
});

test('a connection that fails ends the session by itself, keeps the reason and can be started again', async () => {
  const { page, peer } = await startRealtime();
  peer.fail();
  assert.equal(page.sessionState(), 'failed');
  assert.equal(page.isRunning(), false);
  assert.equal(page.sessionButton(), 'Start');
  assert.deepEqual(page.notes(), ['Error: The connection was lost. Start again for a new session.']);
  assert.equal(peer.closed, true);
  assert.equal((await page.storedRecords()).length, 1, 'the failed session is kept with its reason');
  page.pressSession();
  await settle(5);
  assert.equal(browser.peers.at(-1) === peer, false, 'a second press opens a new connection');
  assert.equal(page.isRunning(), true);
  assert.deepEqual(page.notes(), [], 'the old error is cleared');
  page.pressSession();
});

test('stopping while the key is being traded for a client secret sends no offer', async () => {
  let answer = null;
  const restore = browser.route(
    '/v1/realtime/client_secrets',
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'openai', model: 'gpt-realtime-2.1' } });
  const sentBefore = browser.requests.length;
  page.pressSession();
  page.typeKey(OPENAI_KEY);
  await settle(5);
  assert.equal(page.sessionState(), 'connecting');
  page.pressSession();
  answer({ status: 200, body: { value: CLIENT_SECRET } });
  await settle(5);
  restore();
  assert.deepEqual(
    browser.requests.slice(sentBefore).map((request) => new URL(request.url).pathname),
    ['/v1/realtime/client_secrets'],
  );
  assert.equal(page.isRunning(), false);
  assert.deepEqual(page.notes(), [], 'stopping early is not an error');
  assert.equal(browser.peers.at(-1).closed, true);
});

test('a refused key is one readable error with the key taken out, and the microphone is released', async () => {
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'openai', model: 'gpt-realtime-2.1' } });
  page.pressSession();
  page.typeKey('sk-wrong-key-for-this-test-000000');
  await settle(5);
  assert.equal(page.sessionState(), 'failed');
  assert.deepEqual(page.notes(), ['Error: HTTP 401: Incorrect API key provided: Bearer [REDACTED]']);
  assert.equal((await page.everythingKept()).includes('sk-wrong-key-for-this-test-000000'), false);
  assert.equal(browser.microphones.at(-1).stopped, true);
  assert.equal(page.field('key-button').disabled, false, 'the key can be changed at once');
});

test('a token from the host skips the key, connects with the token and sends the settings as an update', async () => {
  const asked = [];
  const before = browser.requests.length;
  const { page, channel } = await startRealtime({
    credentials: {
      openai: (request) => {
        asked.push(request);
        return { token: CLIENT_SECRET };
      },
    },
  });
  assert.equal(page.part('key-dialog').open, false);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].adapterId, 'openai-realtime');
  assert.equal(asked[0].sessionRequest.body.session.model, 'gpt-realtime-2.1');
  assert.deepEqual(
    browser.requests.slice(before).map((request) => request.url),
    ['https://api.openai.com/v1/realtime/calls'],
    'no secret is minted',
  );
  assert.equal(browser.requests.at(-1).headers.Authorization, `Bearer ${CLIENT_SECRET}`);
  assert.equal(channel.sent[0].type, 'session.update');
  assert.equal(page.field('key-button'), null, 'a host credential shows no key button');
  assert.equal(page.sessionStorage.keys().length, 0);
  page.pressSession();
});

test('the host can trade the offer itself, and then the browser never calls openai', async () => {
  const before = browser.requests.length;
  const offers = [];
  const { page, peer } = await startRealtime({
    credentials: {
      openai: {
        exchangeSdp: async (offerSdp) => {
          offers.push(offerSdp);
          return ANSWER_SDP;
        },
      },
    },
  });
  assert.deepEqual(offers, ['v=0 fake offer']);
  assert.equal(browser.requests.length, before);
  assert.deepEqual(peer.remoteDescription, { type: 'answer', sdp: ANSWER_SDP });
  assert.equal(page.sessionState(), 'ready');
  page.pressSession();
});

test('leaving the page ends the session at once', async () => {
  const { page, peer, channel } = await startRealtime();
  callerSpeaks(channel, 'item_1', 'Hello?');
  browser.firePage('pagehide');
  assert.equal(page.isRunning(), false);
  assert.equal(peer.closed, true);
  assert.equal((await page.storedRecords()).length, 1);
  const quiet = await startRealtime();
  browser.firePage('pagehide');
  assert.equal((await quiet.page.storedRecords()).length, 0, 'a session where nothing was said is not kept');
});
