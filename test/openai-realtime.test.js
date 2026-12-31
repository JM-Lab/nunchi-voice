import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRealtimeSessionConfig, openaiRealtimeAdapter } from '../src/adapters/openai-realtime.js';
import { MODEL_PRICES, OPENAI_REALTIME_DATA } from '../src/data/engines.js';
import { defaultSettings } from '../src/lib/fields.js';
import { createMetrics } from '../src/lib/metrics.js';

const DEFAULTS = defaultSettings(openaiRealtimeAdapter.fields);

test('server vad settings become the documented turn_detection shape', () => {
  const config = buildRealtimeSessionConfig({ ...DEFAULTS, idleTimeoutMs: 8000, noiseReduction: 'far_field' });
  assert.deepEqual(config.audio.input.turn_detection, {
    type: 'server_vad',
    threshold: 0.5,
    prefix_padding_ms: 300,
    silence_duration_ms: 500,
    create_response: true,
    interrupt_response: true,
    idle_timeout_ms: 8000,
  });
  assert.deepEqual(config.audio.input.noise_reduction, { type: 'far_field' });
  assert.deepEqual(config.output_modalities, ['audio']);
  assert.equal(config.max_output_tokens, 'inf', 'no limit is sent as inf, the documented default');
  assert.equal(buildRealtimeSessionConfig({ ...DEFAULTS, maxOutputTokens: 900 }).max_output_tokens, 900);
});

test('the transcript language goes in the shape each transcription model takes', () => {
  const transcription = (settings) => buildRealtimeSessionConfig({ ...DEFAULTS, ...settings }).audio.input.transcription;
  assert.deepEqual(transcription({}), { model: 'gpt-transcribe' });
  assert.deepEqual(transcription({ language: 'ko' }), { model: 'gpt-transcribe', languages: ['ko'] });
  assert.deepEqual(transcription({ language: 'en-GB' }), { model: 'gpt-transcribe', languages: ['en'] }, 'only the language part of a locale is sent');
  assert.deepEqual(transcription({ language: 'ko', transcriptionModel: 'gpt-realtime-whisper' }), { model: 'gpt-realtime-whisper', language: 'ko' });
  assert.deepEqual(transcription({ language: 'ko', transcriptionModel: 'whisper-1' }), { model: 'whisper-1', language: 'ko' });
});

test('semantic vad carries eagerness and turning detection off sends null', () => {
  const semantic = buildRealtimeSessionConfig({ ...DEFAULTS, turnDetection: 'semantic_vad', eagerness: 'high' });
  assert.deepEqual(semantic.audio.input.turn_detection, { type: 'semantic_vad', eagerness: 'high', create_response: true, interrupt_response: true });
  assert.equal(buildRealtimeSessionConfig({ ...DEFAULTS, turnDetection: 'none' }).audio.input.turn_detection, null);
  assert.equal(buildRealtimeSessionConfig({ ...DEFAULTS, noiseReduction: 'off' }).audio.input.noise_reduction, null);
});

test('a live update leaves the model out and opening asks for a client secret', () => {
  const [update] = openaiRealtimeAdapter.updateMessages(DEFAULTS);
  assert.equal(update.type, 'session.update');
  assert.equal('model' in update.session, false);
  assert.equal('voice' in update.session.audio.output, false, 'the voice cannot change once the model has spoken');
  assert.equal(update.session.audio.output.speed, 1);
  const request = openaiRealtimeAdapter.openRequest(DEFAULTS);
  assert.equal(request.path, '/v1/realtime/client_secrets');
  assert.equal(request.body.session.model, 'gpt-realtime-2.1');
});

test('server events become normalized events and audio start is reported once per response', () => {
  const state = openaiRealtimeAdapter.createState();
  const normalize = (message) => openaiRealtimeAdapter.normalize(message, state);
  assert.deepEqual(normalize({ type: 'session.created' }), [
    { type: 'state', state: 'connected' },
    { type: 'state', state: 'ready' },
  ]);
  assert.deepEqual(normalize({ type: 'input_audio_buffer.speech_started', item_id: 'item_1' }), [{ type: 'vad.start', turnId: 'item_1' }]);
  assert.deepEqual(normalize({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'item_1', transcript: 'hello' }), [
    { type: 'user.final', turnId: 'item_1', text: 'hello' },
  ]);
  const audioDelta = { type: 'response.output_audio.delta', response_id: 'resp_1', item_id: 'item_2', delta: 'AAAA' };
  assert.deepEqual(normalize(audioDelta), [{ type: 'audio.out.start', turnId: 'resp_1', itemId: 'item_2' }]);
  assert.deepEqual(normalize(audioDelta), []);
  assert.deepEqual(normalize({ type: 'unknown.event' }), []);
});

test('a cancelled response closes the audio and the bubble and still reports usage', () => {
  const state = openaiRealtimeAdapter.createState();
  const usage = { input_token_details: { audio_tokens: 30 }, output_token_details: { audio_tokens: 50 } };
  const events = openaiRealtimeAdapter.normalize({ type: 'response.done', response: { id: 'resp_9', status: 'cancelled', usage } }, state);
  assert.deepEqual(
    events.map((event) => event.type),
    ['audio.out.end', 'bot.final', 'usage'],
  );
  assert.equal(events[2].usage.outputAudioTokens, 50);
  assert.deepEqual(
    openaiRealtimeAdapter.normalize({ type: 'output_audio_buffer.started', response_id: 'resp_9' }, state),
    [],
    'an ended answer does not start',
  );
});

test('an answer is cut once, by whichever message says so first, and not by speech alone', () => {
  const cleared = { type: 'output_audio_buffer.cleared', response_id: 'resp_1' };
  const cancelled = { type: 'response.done', response: { id: 'resp_1', status: 'cancelled' } };
  for (const [first, second] of [
    [cleared, cancelled],
    [cancelled, cleared],
  ]) {
    const state = openaiRealtimeAdapter.createState();
    const types = (message) => openaiRealtimeAdapter.normalize(message, state).map((event) => event.type);
    types({ type: 'output_audio_buffer.started', response_id: 'resp_1' });
    assert.deepEqual(types({ type: 'input_audio_buffer.speech_started', item_id: 'item_2' }), ['vad.start']);
    assert.deepEqual(types(first).slice(0, 2), ['interrupted', 'audio.out.end']);
    assert.equal(
      types(second).some((type) => ['interrupted', 'audio.out.end'].includes(type)),
      false,
    );
  }
});

test('speech clears the waiting sound, and the answer is cut only when the server does not go on with it', () => {
  const eventsAfterSpeech = (messages) => {
    const state = openaiRealtimeAdapter.createState();
    const types = (message) => openaiRealtimeAdapter.normalize(message, state).map((event) => event.type);
    types({ type: 'response.created', response: { id: 'resp_1' } });
    types({ type: 'output_audio_buffer.started', response_id: 'resp_1' });
    return messages.flatMap(types).filter((type) => ['interrupted', 'audio.out.end'].includes(type));
  };
  const cleared = { type: 'output_audio_buffer.cleared', response_id: 'resp_1' };
  const doneAs = (status) => ({ type: 'response.done', response: { id: 'resp_1', status } });
  assert.deepEqual(eventsAfterSpeech([cleared]), [], 'not known yet');
  assert.deepEqual(eventsAfterSpeech([cleared, doneAs('cancelled')]), ['interrupted', 'audio.out.end']);
  assert.deepEqual(eventsAfterSpeech([cleared, doneAs('completed')]), ['audio.out.end'], 'interruptions are off');
  assert.deepEqual(eventsAfterSpeech([doneAs('completed'), cleared]), ['interrupted', 'audio.out.end'], 'the rest was made and never heard');
});

test('a failed response and a failed transcription show the reason without ending the session', () => {
  const state = openaiRealtimeAdapter.createState();
  const failed = { id: 'resp_3', status: 'failed', status_details: { type: 'failed', error: { code: 'server_error', message: 'The model is overloaded.' } } };
  const events = openaiRealtimeAdapter.normalize({ type: 'response.done', response: failed }, state);
  assert.deepEqual(
    events.map((event) => event.type),
    ['error', 'usage'],
  );
  assert.equal(events[0].message, 'The model is overloaded.');
  const transcription = {
    type: 'conversation.item.input_audio_transcription.failed',
    item_id: 'item_1',
    error: { code: 'audio_unintelligible', message: 'The audio could not be transcribed.' },
  };
  assert.deepEqual(openaiRealtimeAdapter.normalize(transcription, state), [{ type: 'error', message: 'The audio could not be transcribed.' }]);
  assert.deepEqual(openaiRealtimeAdapter.normalize({ type: 'error' }, state), [{ type: 'error', message: 'error.unknown' }]);
  assert.deepEqual(openaiRealtimeAdapter.normalize({ type: 'error', error: { message: '' } }, state), [{ type: 'error', message: 'error.unknown' }]);
});

test('typed text becomes a user message and a request for a response, and a truncate carries the played time', () => {
  assert.deepEqual(openaiRealtimeAdapter.textMessages('hello', openaiRealtimeAdapter.createState()), [
    { type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hello' }] } },
    { type: 'response.create' },
  ]);
  assert.deepEqual(openaiRealtimeAdapter.interruptMessages({ itemId: 'item_2', playedMs: 1234.6 }), [
    { type: 'conversation.item.truncate', item_id: 'item_2', content_index: 0, audio_end_ms: 1235 },
  ]);
  assert.equal(openaiRealtimeAdapter.interruptMessages({ itemId: 'item_2', playedMs: -5 })[0].audio_end_ms, 0);
});

function answerInProgress() {
  const state = openaiRealtimeAdapter.createState();
  const receive = (message) => ({
    events: openaiRealtimeAdapter.normalize(message, state).map((event) => event.type),
    replies: openaiRealtimeAdapter.replyMessages(message, state).map((reply) => reply.type),
  });
  const type = () => openaiRealtimeAdapter.textMessages('hello', state).map((message) => message.type);
  receive({ type: 'response.created', response: { id: 'resp_1' } });
  receive({ type: 'output_audio_buffer.started', response_id: 'resp_1' });
  return { receive, type };
}

const doneAs = (status) => ({ type: 'response.done', response: { id: 'resp_1', status } });
const CLEARED = { type: 'output_audio_buffer.cleared', response_id: 'resp_1' };

test('text typed over an answer cancels it, and a new one is asked for once the server has let go of the first', () => {
  const { receive, type } = answerInProgress();
  const cutAndSend = ['response.cancel', 'output_audio_buffer.clear', 'conversation.item.create'];
  assert.deepEqual(type(), cutAndSend);
  assert.deepEqual(type(), cutAndSend, 'a second text waits for the same answer');
  assert.deepEqual(receive(CLEARED), { events: [], replies: [] });
  const cancelled = receive(doneAs('cancelled'));
  assert.deepEqual(cancelled.events.slice(0, 2), ['interrupted', 'audio.out.end']);
  assert.deepEqual(cancelled.replies, ['response.create'], 'both texts get one answer');
  receive({ type: 'response.created', response: { id: 'resp_2' } });
  assert.deepEqual(receive({ type: 'response.done', response: { id: 'resp_2', status: 'completed' } }).replies, []);
});

test('text typed when only the sound of an answer is left stops the sound and asks right away', () => {
  const { receive, type } = answerInProgress();
  receive(doneAs('completed'));
  assert.deepEqual(type(), ['output_audio_buffer.clear', 'conversation.item.create', 'response.create']);
  assert.deepEqual(receive(CLEARED).events, ['interrupted', 'audio.out.end']);
  assert.deepEqual(type(), ['conversation.item.create', 'response.create'], 'nothing sounds any more');
});

test('a cancel that comes too late is no error, and the text still gets its answer', () => {
  const { receive, type } = answerInProgress();
  type();
  assert.deepEqual(receive(doneAs('completed')).replies, ['response.create']);
  assert.deepEqual(receive({ type: 'error', error: { code: 'response_cancel_not_active', message: 'Cancellation failed' } }).events, []);
  assert.deepEqual(receive({ type: 'error', error: { code: 'server_error', message: 'Overloaded' } }).events, ['error']);
});

test('the transcript events fill the bubbles, with typed output as text', () => {
  const state = openaiRealtimeAdapter.createState();
  const normalize = (message) => openaiRealtimeAdapter.normalize(message, state);
  assert.deepEqual(normalize({ type: 'session.updated' }), [{ type: 'state', state: 'ready' }]);
  assert.deepEqual(normalize({ type: 'input_audio_buffer.speech_stopped', item_id: 'item_1' }), [{ type: 'vad.stop', turnId: 'item_1' }]);
  assert.deepEqual(normalize({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'item_1', delta: 'hel' }), [
    { type: 'user.partial', turnId: 'item_1', delta: 'hel' },
  ]);
  assert.deepEqual(normalize({ type: 'response.output_text.delta', response_id: 'resp_1', delta: 'Hi' }), [
    { type: 'bot.partial', turnId: 'resp_1', delta: 'Hi' },
  ]);
  assert.deepEqual(normalize({ type: 'response.output_text.done', response_id: 'resp_1', text: 'Hi there' }), [
    { type: 'bot.final', turnId: 'resp_1', text: 'Hi there' },
  ]);
  assert.deepEqual(normalize({ type: 'response.output_audio_transcript.done', response_id: 'resp_2', transcript: 'Spoken' }), [
    { type: 'bot.final', turnId: 'resp_2', text: 'Spoken' },
  ]);
  assert.equal(openaiRealtimeAdapter.audioChunk({ type: 'response.output_audio.delta', delta: 'AAAA' }), 'AAAA');
  assert.equal(openaiRealtimeAdapter.audioChunk({ type: 'response.done' }), null);
});

test('usage is reported per modality, with the cached part of the input', () => {
  const usage = {
    input_token_details: { audio_tokens: 900, text_tokens: 700, cached_tokens: 600, cached_tokens_details: { audio_tokens: 400, text_tokens: 200 } },
    output_token_details: { audio_tokens: 500, text_tokens: 300 },
  };
  const [event] = openaiRealtimeAdapter.normalize(
    { type: 'response.done', response: { id: 'resp_1', status: 'completed', usage } },
    openaiRealtimeAdapter.createState(),
  );
  assert.deepEqual(event, {
    type: 'usage',
    usage: { inputAudioTokens: 900, inputTextTokens: 700, cachedAudioTokens: 400, cachedTextTokens: 200, outputAudioTokens: 500, outputTextTokens: 300 },
  });
});

test('every model that can write down the speech has a price', () => {
  for (const model of OPENAI_REALTIME_DATA.transcriptionModels) assert.ok(MODEL_PRICES[model], model);
});

test('a transcript brings the usage of the model that wrote it, in seconds or in tokens', () => {
  const usageOf = (usage) =>
    openaiRealtimeAdapter
      .normalize(
        { type: 'conversation.item.input_audio_transcription.completed', item_id: 'item_1', transcript: 'hello', usage },
        openaiRealtimeAdapter.createState(),
      )
      .slice(1);
  assert.deepEqual(usageOf({ type: 'duration', seconds: 3.2 }), [{ type: 'usage', part: 'transcription', usage: { seconds: 3.2 } }]);
  const tokens = { type: 'tokens', total_tokens: 22, input_tokens: 13, output_tokens: 9 };
  assert.deepEqual(usageOf({ ...tokens, input_token_details: { text_tokens: 2, audio_tokens: 11 } }), [
    { type: 'usage', part: 'transcription', usage: { inputAudioTokens: 11, inputTextTokens: 2, inputOtherTokens: 0, outputTextTokens: 9 } },
  ]);
  assert.deepEqual(
    usageOf(tokens),
    [{ type: 'usage', part: 'transcription', usage: { inputAudioTokens: 0, inputTextTokens: 0, inputOtherTokens: 13, outputTextTokens: 9 } }],
    'tokens of an unnamed kind are kept apart',
  );
  assert.deepEqual(usageOf(null), []);
});

test('the browser mints a client secret with the key and sends the offer with the secret', async () => {
  const posts = [];
  const answers = [{ value: 'ek_secret' }, 'v=0 answer'];
  const http = {
    post: async (call) => {
      posts.push(call);
      return answers.shift();
    },
  };
  const request = openaiRealtimeAdapter.openRequest(DEFAULTS);
  const answer = await openaiRealtimeAdapter.webrtc.exchangeSdp({
    http,
    credential: { apiKey: 'sk-test' },
    request,
    offerSdp: 'v=0 offer',
    sendLogged: () => assert.fail('no update with a key'),
  });
  assert.equal(answer, 'v=0 answer');
  assert.deepEqual(
    posts.map((call) => [call.path, call.bearer]),
    [
      ['/v1/realtime/client_secrets', 'sk-test'],
      ['/v1/realtime/calls', 'ek_secret'],
    ],
  );
  assert.equal(openaiRealtimeAdapter.webrtc.waitForIceGathering, false);
  const noSecret = { post: async () => ({}) };
  await assert.rejects(
    openaiRealtimeAdapter.webrtc.exchangeSdp({ http: noSecret, credential: { apiKey: 'sk-test' }, request, offerSdp: 'v=0 offer' }),
    /error.noClientSecret/,
  );
  const jsonAnswer = { post: async () => ({ unexpected: true }) };
  await assert.rejects(
    openaiRealtimeAdapter.webrtc.exchangeSdp({ http: jsonAnswer, credential: { token: 'ek_host' }, request, offerSdp: 'v=0 offer', sendLogged: () => {} }),
    /error.noSdpAnswer/,
  );
});

test('in webrtc the playback buffer, not the transcript, marks when the answer starts and stops', () => {
  const state = openaiRealtimeAdapter.createState();
  const types = (message) => openaiRealtimeAdapter.normalize(message, state).map((event) => event.type);
  assert.deepEqual(
    types({ type: 'response.output_audio_transcript.delta', response_id: 'resp_1', delta: 'Hi' }),
    ['bot.partial'],
    'the words arrive before the sound',
  );
  assert.deepEqual(types({ type: 'output_audio_buffer.started', response_id: 'resp_1' }), ['audio.out.start']);
  assert.deepEqual(types({ type: 'output_audio_buffer.started', response_id: 'resp_1' }), []);
  assert.deepEqual(types({ type: 'response.output_audio.done', response_id: 'resp_1' }), [], 'the sound was generated, and is still playing');
  assert.deepEqual(types({ type: 'output_audio_buffer.stopped', response_id: 'resp_1' }), ['audio.out.end']);
  assert.deepEqual(types({ type: 'output_audio_buffer.stopped', response_id: 'resp_1' }), []);
  assert.deepEqual(types({ type: 'output_audio_buffer.cleared' }), []);
});

test('a one word answer whose sound is generated before playback begins still starts and stops once', () => {
  const state = openaiRealtimeAdapter.createState();
  const types = (message) => openaiRealtimeAdapter.normalize(message, state).map((event) => event.type);
  assert.deepEqual(types({ type: 'response.output_audio_transcript.delta', response_id: 'resp_1', delta: 'pong' }), ['bot.partial']);
  assert.deepEqual(types({ type: 'response.output_audio.done', response_id: 'resp_1' }), []);
  assert.deepEqual(types({ type: 'output_audio_buffer.started', response_id: 'resp_1' }), ['audio.out.start']);
  assert.deepEqual(types({ type: 'output_audio_buffer.stopped', response_id: 'resp_1' }), ['audio.out.end']);
});

test('sound that arrives as chunks ends when the last chunk is announced', () => {
  const state = openaiRealtimeAdapter.createState();
  const types = (message) => openaiRealtimeAdapter.normalize(message, state).map((event) => event.type);
  assert.deepEqual(types({ type: 'response.output_audio.delta', response_id: 'resp_1', item_id: 'item_1', delta: 'AAAA' }), ['audio.out.start']);
  assert.deepEqual(types({ type: 'response.output_audio.done', response_id: 'resp_1' }), ['audio.out.end']);
});

test('a spoken exchange in the order the real server sends it is timed from the end of speech to the first sound', () => {
  const state = openaiRealtimeAdapter.createState();
  const metrics = createMetrics();
  const heard = [];
  const receive = (message, at) => {
    for (const event of openaiRealtimeAdapter.normalize(message, state)) {
      heard.push(event.type);
      metrics.record({ ...event, at });
    }
  };
  receive({ type: 'input_audio_buffer.speech_started', item_id: 'item_user', audio_start_ms: 180 }, 2022);
  receive({ type: 'input_audio_buffer.speech_stopped', item_id: 'item_user', audio_end_ms: 8064 }, 9597);
  receive({ type: 'response.created', response: { id: 'resp_1', status: 'in_progress' } }, 9603);
  receive({ type: 'response.output_audio_transcript.delta', response_id: 'resp_1', item_id: 'item_bot', delta: 'I can hear you' }, 10002);
  receive({ type: 'output_audio_buffer.started', response_id: 'resp_1' }, 10165);
  receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'item_user', transcript: 'Sure.' }, 10317);
  receive({ type: 'response.output_audio.done', response_id: 'resp_1', item_id: 'item_bot' }, 10753);
  receive({ type: 'response.output_audio_transcript.done', response_id: 'resp_1', item_id: 'item_bot', transcript: 'I can hear you clearly.' }, 10754);
  receive(
    {
      type: 'response.done',
      response: {
        id: 'resp_1',
        status: 'completed',
        usage: { input_token_details: { audio_tokens: 78, text_tokens: 28 }, output_token_details: { audio_tokens: 78, text_tokens: 44 } },
      },
    },
    10758,
  );
  receive({ type: 'output_audio_buffer.stopped', response_id: 'resp_1' }, 13863);
  assert.deepEqual(heard, ['vad.start', 'vad.stop', 'bot.partial', 'audio.out.start', 'user.final', 'bot.final', 'usage', 'audio.out.end']);
  assert.deepEqual(metrics.summary().latencyByTurn, { resp_1: 568 });
});
