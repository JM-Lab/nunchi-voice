import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLiveSessionConfig, openaiLiveAdapter } from '../src/adapters/openai-live.js';
import { OPENAI_LIVE_DATA } from '../src/data/engines.js';
import { defaultSettings, visibleFields } from '../src/lib/fields.js';
import { createMetrics } from '../src/lib/metrics.js';

const DEFAULTS = defaultSettings(openaiLiveAdapter.fields);

function startedAdapter() {
  const state = openaiLiveAdapter.createState();
  const normalize = (message, at) => openaiLiveAdapter.normalize(message, state, at);
  const types = (message, at) => normalize(message, at).map((event) => event.type);
  const tickTypes = (at) => openaiLiveAdapter.tick(state, at).map((event) => event.type);
  return { state, normalize, types, tickTypes };
}

function measuredAdapter() {
  const state = openaiLiveAdapter.createState();
  const metrics = createMetrics();
  const heard = [];
  const record = (events, at) => {
    for (const event of events) {
      heard.push(event.type);
      metrics.record({ ...event, at: event.at ?? at });
    }
  };
  return {
    heard,
    receive: (message, at) => record(openaiLiveAdapter.normalize(message, state, at), at),
    tickUntil: (endAt, fromAt) => {
      for (let at = fromAt; at <= endAt; at += 250) record(openaiLiveAdapter.tick(state, at), at);
    },
    replyDelays: () => metrics.summary().latencyByTurn,
  };
}

const input = (delta, startMs, endMs) => ({ type: 'session.input_transcript.delta', delta, start_ms: startMs, end_ms: endMs });
const output = (delta, startMs, endMs) => ({ type: 'session.output_transcript.delta', delta, start_ms: startMs, end_ms: endMs });

test('the default session request names the newest model and adds nothing optional', () => {
  assert.equal(DEFAULTS.model, 'gpt-live-1.2');
  assert.deepEqual(buildLiveSessionConfig(DEFAULTS), { model: 'gpt-live-1.2', instructions: '', audio: { output: { voice: 'marin' } } });
  const request = openaiLiveAdapter.openRequest(DEFAULTS);
  assert.equal(request.path, '/v1/live/sessions');
  assert.equal(request.body.session.model, 'gpt-live-1.2');
});

test('standby sends a speech wake policy and puts the idle timeout on the session itself', () => {
  assert.deepEqual(buildLiveSessionConfig({ ...DEFAULTS, standby: true }).wake_policy, { type: 'speech' });
  const configured = buildLiveSessionConfig({ ...DEFAULTS, standby: true, wakeVadThreshold: 0.6, idleTimeoutS: 20.4 });
  assert.deepEqual(configured.wake_policy, { type: 'speech', vad_threshold: 0.6 });
  assert.equal(configured.idle_timeout_s, 20, 'the timeout is a whole number of seconds');
  const standbyOff = buildLiveSessionConfig({ ...DEFAULTS, wakeVadThreshold: 0.6, idleTimeoutS: 20 });
  assert.equal('wake_policy' in standbyOff, false, 'the standby values are not sent while standby is off');
  assert.equal('idle_timeout_s' in standbyOff, false);
});

test('the standby fields show only while standby is on', () => {
  const keysWhen = (settings) => visibleFields(openaiLiveAdapter.fields, settings).map((field) => field.key);
  assert.equal(keysWhen(DEFAULTS).includes('wakeVadThreshold'), false);
  assert.deepEqual(keysWhen({ ...DEFAULTS, standby: true }).slice(-3), ['wakeVadThreshold', 'idleTimeoutS', 'delegationModel']);
});

test('eagerness and a delegation model are sent only when they differ from the default', () => {
  assert.equal(buildLiveSessionConfig({ ...DEFAULTS, speechEagerness: 'high' }).speech_eagerness, 'high');
  assert.equal('speech_eagerness' in buildLiveSessionConfig(DEFAULTS), false);
  const delegated = buildLiveSessionConfig({ ...DEFAULTS, delegationModel: ' gpt-6-luna ' });
  assert.deepEqual(delegated.delegation, { type: 'responses', responses: { model: 'gpt-6-luna' } });
});

test('the voice list offers the korean voices and every name once', () => {
  assert.ok(OPENAI_LIVE_DATA.voices.includes('noeul'));
  assert.ok(OPENAI_LIVE_DATA.voices.includes('sandeul'));
  assert.equal(new Set(OPENAI_LIVE_DATA.voices).size, OPENAI_LIVE_DATA.voices.length);
  assert.equal(OPENAI_LIVE_DATA.voices.length, 48);
});

test('the key creates the session with the offer and the answer comes from transport.sdp', async () => {
  const posts = [];
  const http = {
    post: async (call) => {
      posts.push(call);
      return { session: { id: 'live_1' }, transport: { type: 'webrtc', sdp: 'v=0 answer' } };
    },
  };
  const request = openaiLiveAdapter.openRequest(DEFAULTS);
  const answer = await openaiLiveAdapter.webrtc.exchangeSdp({ http, credential: { apiKey: 'sk-test' }, request, offerSdp: 'v=0 offer' });
  assert.equal(answer, 'v=0 answer');
  assert.equal(posts[0].path, '/v1/live/sessions');
  assert.deepEqual(JSON.parse(posts[0].body).transport, { type: 'webrtc', sdp: 'v=0 offer' });
  assert.equal(openaiLiveAdapter.webrtc.waitForIceGathering, true);
  const noAnswer = { post: async () => ({ session: { id: 'live_1' } }) };
  await assert.rejects(
    openaiLiveAdapter.webrtc.exchangeSdp({ http: noAnswer, credential: { apiKey: 'sk-test' }, request, offerSdp: 'v=0 offer' }),
    /error.noSdpAnswer/,
  );
});

test('typed text goes in as silent context that asks for a spoken reply', () => {
  assert.equal(openaiLiveAdapter.capabilities.textInput, true);
  assert.deepEqual(openaiLiveAdapter.textMessages('I said "hi"', openaiLiveAdapter.createState()), [
    {
      type: 'session.thinking.append',
      delegation_id: null,
      content: 'The caller typed "I said \\"hi\\"". Reply aloud now.',
    },
  ]);
});

test('ending says session.close first', () => {
  assert.deepEqual(openaiLiveAdapter.farewellMessages(), [{ type: 'session.close' }]);
});

test('a reply after the caller stops closes their speech at the last delta and starts the answer', () => {
  const { normalize, types } = startedAdapter();
  assert.deepEqual(types(input('hi ', 0, 200), 100), ['vad.start', 'user.partial']);
  assert.deepEqual(types(input('there', 200, 400), 300), ['user.partial']);
  const events = normalize(output('hello', 900, 1100), 900);
  assert.deepEqual(
    events.map((event) => event.type),
    ['vad.stop', 'audio.out.start', 'bot.partial'],
  );
  assert.deepEqual(events[0], { type: 'vad.stop', turnId: 'user-1', inferred: true, at: 300 });
});

test('quiet turns are finished by the tick, the caller first', () => {
  const { types, tickTypes } = startedAdapter();
  types(input('hi', 0, 200), 100);
  types(output('answer', 900, 1100), 1000);
  assert.deepEqual(tickTypes(1500), []);
  assert.deepEqual(tickTypes(1700), ['user.final']);
  assert.deepEqual(tickTypes(2400), []);
  assert.deepEqual(tickTypes(2600), ['audio.out.end', 'bot.final']);
  assert.deepEqual(tickTypes(9000), []);
});

test('a caller who is never answered still gets their turn closed', () => {
  const { normalize, types, tickTypes } = startedAdapter();
  types(input('hello', 0, 300), 300);
  assert.deepEqual(tickTypes(1900), ['vad.stop', 'user.final']);
  types(input('anyone there', 2000, 2500), 2500);
  const closed = normalize({ type: 'session.closed', reason: 'close_requested' }, 2800);
  assert.deepEqual(
    closed.map((event) => event.type),
    ['vad.stop', 'user.final', 'state'],
  );
  assert.equal(closed[1].text, 'anyone there');
});

test('a caller who keeps talking over a short acknowledgment stays in one bubble', () => {
  const { normalize, types, tickTypes } = startedAdapter();
  types(input('I would like', 1000, 1400), 1400);
  assert.deepEqual(types(output('Sure', 1450, 1700), 1700), ['vad.stop', 'audio.out.start', 'bot.partial']);
  assert.deepEqual(types(input(' to change my booking', 1500, 2400), 2400), ['user.partial'], 'no new turn and no interruption');
  assert.deepEqual(tickTypes(3300), ['audio.out.end', 'bot.final']);
  const answer = normalize(output('Which booking?', 3400, 3900), 3500);
  assert.deepEqual(
    answer.map((event) => event.type),
    ['vad.stop', 'audio.out.start', 'bot.partial'],
  );
  assert.equal(answer[0].at, 2400, 'the reply delay counts from the end of the longer sentence');
  assert.equal(answer[1].turnId, 'bot-2');
});

test('words written down late, after the answer began, do not report a second end of speech', () => {
  const { heard, receive, tickUntil, replyDelays } = measuredAdapter();
  receive(input('Is the store open', 500, 1000), 1000);
  receive(output('Yes, ', 1400, 1600), 1500);
  receive(input(' today?', 1000, 1300), 1800);
  receive(output('until nine.', 1600, 2400), 2500);
  tickUntil(4500, 2750);
  receive(output('Anything else?', 9800, 10400), 10000);
  assert.equal(heard.filter((type) => type === 'vad.stop').length, 1, 'one end of speech for one sentence');
  assert.deepEqual(replyDelays(), {}, 'an end of speech guessed from transcripts is not timed');
});

test('a caller who talks over an answer that simply goes on is heard stopping once', () => {
  const { heard, receive, tickUntil, replyDelays } = measuredAdapter();
  receive(input('Tell me about', 500, 1000), 1000);
  receive(output('Sure. ', 1400, 1600), 1500);
  receive(input(' the opening hours', 1500, 2000), 2000);
  receive(output('We open at nine.', 2100, 2900), 2400);
  tickUntil(4500, 2500);
  receive(output('Anything else?', 9800, 10400), 10000);
  assert.equal(heard.filter((type) => type === 'vad.stop').length, 1);
  assert.deepEqual(replyDelays(), {});
});

test('late words that open a turn of their own never report speech starting or stopping', () => {
  const { heard, receive, tickUntil, replyDelays } = measuredAdapter();
  receive(input('first part', 0, 800), 800);
  tickUntil(2500, 1000);
  receive(output('Answer', 3000, 3400), 3100);
  receive(input(' second part', 900, 1400), 3200);
  receive(input(' and a third', 1400, 1900), 3300);
  tickUntil(6000, 3500);
  receive(output('More by itself', 11800, 12400), 12000);
  assert.deepEqual(
    heard.filter((type) => type.startsWith('vad.')),
    ['vad.start', 'vad.stop'],
  );
  assert.deepEqual(replyDelays(), {});
});

test('an exchange in the order the real server sends it, with the last words written down as the answer begins, has no reply delay', () => {
  const { heard, receive, tickUntil, replyDelays } = measuredAdapter();
  receive(input(' Sure,', 1600, 1800), 4412);
  receive(input(' plenty of', 7000, 7200), 9745);
  receive(input(' seats', 7400, 7600), 10335);
  receive(output(' Sounds', 7400, 7600), 10336);
  receive(input('.', 7600, 7800), 10480);
  receive(output(' clear', 7600, 7800), 10483);
  receive(output(' on my end.', 8600, 8800), 11413);
  tickUntil(13500, 11500);
  assert.deepEqual(
    heard.filter((type) => !type.endsWith('.partial')),
    ['vad.start', 'vad.stop', 'audio.out.start', 'user.final', 'audio.out.end', 'bot.final'],
  );
  assert.deepEqual(replyDelays(), {}, 'the server never says when the caller stopped, so there is nothing honest to time');
});

test('new speech while the model talks is an interruption that ends the answer', () => {
  const { types, tickTypes } = startedAdapter();
  types(input('tell me a story', 0, 900), 900);
  types(output('Once upon a time', 1500, 2500), 1600);
  assert.deepEqual(tickTypes(2500), ['user.final']);
  types(output(' there was', 2500, 3000), 3000);
  assert.deepEqual(types(input('wait', 3100, 3300), 3300), ['vad.start', 'interrupted', 'audio.out.end', 'bot.final', 'user.partial']);
});

test('typed text ends the answer it was typed over once the server has taken it in, and the next words are a new answer', () => {
  const { state, normalize, types } = startedAdapter();
  const takenIn = (startMs) => ({ type: 'session.thinking.appended', start_ms: startMs, end_ms: startMs + 200 });
  types(output(' winding stairs', 17600, 17800), 21242);
  assert.deepEqual(types(takenIn(17800), 21300), [], 'nothing was typed over this answer');
  openaiLiveAdapter.textMessages('Reply with one word', state);
  assert.deepEqual(types(output(' with a', 18000, 18200), 21610), ['bot.partial'], 'words already on their way stay with the old answer');
  assert.deepEqual(types(takenIn(18400), 22019), ['interrupted', 'audio.out.end', 'bot.final']);
  assert.deepEqual(normalize(output(' pong', 18800, 19000), 22449), [
    { type: 'audio.out.start', turnId: 'bot-2' },
    { type: 'bot.partial', turnId: 'bot-2', delta: ' pong' },
  ]);
});

test('words spoken before the answer but written down late do not count as an interruption', () => {
  const { types, tickTypes } = startedAdapter();
  types(input('first part', 0, 800), 800);
  assert.deepEqual(tickTypes(2400), ['vad.stop', 'user.final']);
  types(output('Answer', 3000, 3400), 3100);
  assert.deepEqual(types(input(' second part', 900, 1400), 3200), ['user.partial'], 'no speech start, so the answer is not cut');
  assert.deepEqual(types(output(' goes on', 3400, 3900), 3500), ['bot.partial']);
});

test('standby is reported from the start, on each pause and on waking', () => {
  const { types } = startedAdapter();
  assert.deepEqual(types({ type: 'session.started', session: { id: 'live_1', wake_policy: { type: 'speech' } } }, 0), ['state', 'state', 'standby.start']);
  assert.deepEqual(types({ type: 'session.resumed' }, 500), ['standby.end']);
  assert.deepEqual(types({ type: 'session.resumed' }, 600), []);
  assert.deepEqual(types({ type: 'session.paused' }, 9000), ['standby.start']);
  assert.deepEqual(
    types(input('hello', 9500, 9900), 9900),
    ['standby.end', 'vad.start', 'user.partial'],
    'speech wakes it even if the wake event was not delivered',
  );
  const plain = startedAdapter();
  assert.deepEqual(plain.types({ type: 'session.started', session: { id: 'live_2' } }, 0), ['state', 'state']);
});

test('a task handed to the client is declined, since no backend is connected', () => {
  const { normalize } = startedAdapter();
  const delegation = { type: 'session.delegation.created', delegation: { id: 'item_9', type: 'delegation', target: 'client' } };
  assert.deepEqual(normalize(delegation, 100), [{ type: 'notice', message: 'notice.noBackend' }]);
  const [reply] = openaiLiveAdapter.replyMessages(delegation);
  assert.equal(reply.type, 'session.commentary.append');
  assert.equal(reply.delegation_id, 'item_9');
  assert.match(reply.content, /No tools or backend/);
  const handled = { type: 'session.delegation.created', delegation: { id: 'item_10', type: 'delegation', target: 'responses' } };
  assert.deepEqual(normalize(handled, 200), []);
  assert.deepEqual(openaiLiveAdapter.replyMessages(handled), []);
  assert.deepEqual(openaiLiveAdapter.replyMessages({ type: 'session.started' }), []);
});

test('the final event closes open turns, reports the last usage and says why the server ended it', () => {
  const { normalize, types } = startedAdapter();
  types(output('half an ans', 100, 500), 500);
  const asked = normalize({ type: 'session.closed', reason: 'close_requested', usage: { seconds: 42 } }, 900);
  assert.deepEqual(
    asked.map((event) => event.type),
    ['audio.out.end', 'bot.final', 'usage', 'state'],
  );
  assert.equal(asked[2].usage.seconds, 42);
  assert.deepEqual(asked.at(-1), { type: 'state', state: 'closed' });
  const reasons = (reason) =>
    startedAdapter()
      .normalize({ type: 'session.closed', reason }, 0)
      .find((event) => event.type === 'disconnected')?.reason;
  assert.equal(reasons('expired'), 'expired');
  assert.equal(reasons('content'), 'content');
  assert.equal(reasons('connection_lost'), 'other');
  assert.equal(reasons('close_requested'), undefined, 'ending it yourself is not a disconnect');
});

test('errors carry the server message and unknown events are ignored', () => {
  const { normalize } = startedAdapter();
  assert.deepEqual(normalize({ type: 'error', error: { code: 'unknown_parameter', message: 'Unknown parameter.' } }, 0), [
    { type: 'error', message: 'Unknown parameter.' },
  ]);
  assert.deepEqual(normalize({ type: 'error' }, 0), [{ type: 'error', message: 'error.unknown' }]);
  assert.deepEqual(normalize({ type: 'error', error: { message: '' } }, 0), [{ type: 'error', message: 'error.unknown' }]);
  assert.deepEqual(normalize({ type: 'session.updated' }, 0), [{ type: 'state', state: 'ready' }]);
  assert.deepEqual(normalize({ type: 'info', code: 'data_channel_permissions' }, 0), []);
});

test('usage is the total of the session so far, with the paused seconds and how full the context is', () => {
  const [event] = openaiLiveAdapter.normalize(
    { type: 'session.usage.updated', usage: { seconds: 90, active_seconds: 60, paused_seconds: 30 }, context_window: { usage_ratio: 0.2 } },
    openaiLiveAdapter.createState(),
    0,
  );
  assert.deepEqual(event, { type: 'usage', cumulative: true, usage: { seconds: 90, pausedSeconds: 30, contextRatio: 0.2 } });
});

test('each answer of the delegate reports its tokens once, however it ends', () => {
  const state = openaiLiveAdapter.createState();
  const usage = {
    input_tokens: 12_000,
    input_tokens_details: { cached_tokens: 4000, cache_write_tokens: 7000 },
    output_tokens: 90,
    output_tokens_details: { reasoning_tokens: 64 },
    total_tokens: 12_090,
  };
  const usageAfter = (type, response) =>
    openaiLiveAdapter.normalize({ type: 'response.event', delegation_id: 'd1', event: { type, response } }, state, 0).filter((event) => event.type === 'usage');
  const reported = {
    type: 'usage',
    part: 'delegate',
    usage: { inputTextTokens: 12_000, cachedTextTokens: 4000, cacheWriteTextTokens: 7000, outputTextTokens: 90 },
  };
  assert.deepEqual(usageAfter('response.completed', { id: 'r1', usage }), [reported]);
  assert.deepEqual(usageAfter('response.completed', { id: 'r1', usage }), [], 'the same answer is not counted again');
  for (const ending of ['response.incomplete', 'response.failed', 'response.cancelled'])
    assert.deepEqual(usageAfter(ending, { id: ending, usage }), [reported], ending);
  assert.deepEqual(usageAfter('response.completed', { id: 'r3', usage: null }), []);
});
