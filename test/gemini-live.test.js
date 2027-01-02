import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGeminiSetup, geminiLiveAdapter } from '../src/adapters/gemini-live.js';
import { GEMINI_LIVE_DATA } from '../src/data/engines.js';
import { defaultSettings } from '../src/lib/fields.js';

const DEFAULTS = defaultSettings(geminiLiveAdapter.fields);
const NO_TOKENS = {
  inputAudioTokens: 0,
  inputTextTokens: 0,
  inputOtherTokens: 0,
  cachedAudioTokens: 0,
  cachedTextTokens: 0,
  outputAudioTokens: 0,
  outputTextTokens: 0,
  outputOtherTokens: 0,
};

function normalizer() {
  const state = geminiLiveAdapter.createState();
  return (message, at = 0) => geminiLiveAdapter.normalize(message, state, at);
}

const types = (events) => events.map((event) => event.type);

test('the default setup asks for audio with the chosen voice, both transcripts, compression and resumption', () => {
  assert.deepEqual(geminiLiveAdapter.openRequest(DEFAULTS), {
    setup: {
      model: 'models/gemini-4-live',
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } } },
      realtimeInputConfig: { automaticActivityDetection: {}, activityHandling: 'START_OF_ACTIVITY_INTERRUPTS' },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      contextWindowCompression: { slidingWindow: {} },
      sessionResumption: {},
    },
  });
});

test('a chosen language goes into the speech config as a BCP-47 code, and empty leaves it out', () => {
  assert.equal(buildGeminiSetup({ ...DEFAULTS, language: ' ko ' }).generationConfig.speechConfig.languageCode, 'ko');
  assert.equal(Object.hasOwn(buildGeminiSetup(DEFAULTS).generationConfig.speechConfig, 'languageCode'), false);
});

test('turn settings, the prompt and thinking map to the documented enums and are left out when default', () => {
  const setup = buildGeminiSetup({
    ...DEFAULTS,
    model: 'gemini-3.8-live-extended-thinking',
    instructions: ' Be brief. ',
    startSensitivity: 'low',
    endSensitivity: 'high',
    prefixPaddingMs: 40,
    silenceDurationMs: 600,
    activityHandling: 'no_interruption',
    thinkingLevel: 'medium',
    inputTranscription: false,
    contextCompression: false,
  });
  assert.deepEqual(setup.systemInstruction, { parts: [{ text: 'Be brief.' }] });
  assert.deepEqual(setup.realtimeInputConfig, {
    automaticActivityDetection: {
      startOfSpeechSensitivity: 'START_SENSITIVITY_LOW',
      endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
      prefixPaddingMs: 40,
      silenceDurationMs: 600,
    },
    activityHandling: 'NO_INTERRUPTION',
  });
  assert.deepEqual(setup.generationConfig.thinkingConfig, { thinkingLevel: 'medium' });
  assert.equal(setup.inputAudioTranscription, undefined);
  assert.equal(setup.contextWindowCompression, undefined);
});

test('a thinking level goes only to the models that take one', () => {
  const thinkingOf = (model, thinkingLevel) => buildGeminiSetup({ ...DEFAULTS, model, thinkingLevel }).generationConfig.thinkingConfig;
  assert.deepEqual(
    ['gemini-4-live', 'gemini-live-1', 'gemini-3.8-live-extended-thinking'].map((model) => thinkingOf(model, 'high')),
    Array(3).fill({ thinkingLevel: 'high' }),
  );
  assert.equal(thinkingOf('gemini-3.8-live', 'high'), undefined, 'this model closes the connection when it gets a level');
  assert.equal(thinkingOf('gemini-4-live', 'default'), undefined);
});

test('a model that must be given a thinking level gets one by default', () => {
  const setup = buildGeminiSetup({ ...DEFAULTS, model: 'gemini-3.8-live-extended-thinking', thinkingLevel: 'default' });
  assert.deepEqual(setup.generationConfig.thinkingConfig, { thinkingLevel: 'low' });
});

test('a spoken turn opens from the transcript, the reply closes it and turn complete finalizes both', () => {
  const normalize = normalizer();
  assert.deepEqual(types(normalize({ setupComplete: {} })), ['state', 'state']);
  assert.deepEqual(types(normalize({ serverContent: { inputTranscription: { text: 'Hi ' } } }, 100)), ['vad.start', 'user.partial']);
  normalize({ serverContent: { inputTranscription: { text: 'there' } } }, 400);
  const audio = normalize({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: 'AAAA' } }] } } }, 1000);
  assert.deepEqual(audio, [
    { type: 'vad.stop', turnId: 'user-1', inferred: true, at: 400 },
    { type: 'audio.out.start', turnId: 'bot-1' },
  ]);
  assert.deepEqual(types(normalize({ serverContent: { outputTranscription: { text: 'Hello' } } }, 1010)), ['bot.partial']);
  assert.deepEqual(types(normalize({ serverContent: { inputTranscription: { text: '!' } } }, 1100)), ['user.partial'], 'a late transcript joins the same turn');
  const done = normalize({ serverContent: { turnComplete: true } }, 2000);
  assert.deepEqual(done, [
    { type: 'audio.out.end', turnId: 'bot-1' },
    { type: 'bot.final', turnId: 'bot-1', text: 'Hello' },
    { type: 'user.final', turnId: 'user-1', text: 'Hi there!' },
  ]);
});

test('an interruption starts the next user turn before closing the reply, and the turn complete after it keeps that turn open', () => {
  const normalize = normalizer();
  normalize({ serverContent: { inputTranscription: { text: 'Is it open late?' } } }, 100);
  normalize({ serverContent: { outputTranscription: { text: 'It usually' } } }, 900);
  assert.deepEqual(types(normalize({ serverContent: { interrupted: true } }, 1500)), ['user.final', 'vad.start', 'interrupted', 'audio.out.end', 'bot.final']);
  assert.deepEqual(types(normalize({ serverContent: { turnComplete: true } }, 1510)), []);
  assert.deepEqual(normalize({ serverContent: { inputTranscription: { text: 'Sorry' } } }, 1700), [{ type: 'user.partial', turnId: 'user-2', delta: 'Sorry' }]);
});

test('an answer cut by typed text opens no caller turn, and speech over the next answer still does', () => {
  const state = geminiLiveAdapter.createState();
  const normalize = (message, at) => geminiLiveAdapter.normalize(message, state, at);
  normalize({ serverContent: { outputTranscription: { text: 'For forty years, Thomas' } } }, 900);
  geminiLiveAdapter.textMessages('Reply with one word', state);
  normalize({ serverContent: { outputTranscription: { text: ' kept his watch' } } }, 1450);
  assert.deepEqual(types(normalize({ serverContent: { interrupted: true } }, 1500)), ['interrupted', 'audio.out.end', 'bot.final']);
  assert.deepEqual(types(normalize({ serverContent: { turnComplete: true } }, 1510)), []);
  normalize({ serverContent: { outputTranscription: { text: 'Pong, and' } } }, 1900);
  assert.deepEqual(types(normalize({ serverContent: { interrupted: true } }, 2300)), ['vad.start', 'interrupted', 'audio.out.end', 'bot.final']);
  assert.deepEqual(types(normalize({ serverContent: { inputTranscription: { text: 'Wait' } } }, 2500)), ['user.partial'], 'late words join the turn');
});

test('words transcribed while the model talks close with the answer and leave the next speech start alone', () => {
  const normalize = normalizer();
  normalize({ serverContent: { inputTranscription: { text: 'Hi' } } }, 100);
  normalize({ serverContent: { outputTranscription: { text: 'Hello' } } }, 900);
  normalize({ serverContent: { turnComplete: true } }, 2000);
  assert.deepEqual(types(normalize({ serverContent: { outputTranscription: { text: 'By the way' } } }, 3000)), ['audio.out.start', 'bot.partial']);
  assert.deepEqual(
    types(normalize({ serverContent: { inputTranscription: { text: 'by the way' } } }, 3200)),
    ['user.partial'],
    'no speech start, so the answer is not cut',
  );
  assert.deepEqual(normalize({ serverContent: { turnComplete: true } }, 4000).at(-1), { type: 'user.final', turnId: 'user-2', text: 'by the way' });
  assert.deepEqual(normalize({ voiceActivity: { type: 'ACTIVITY_START' } }, 5000), [{ type: 'vad.start', turnId: 'user-3', inferred: false }]);
  assert.deepEqual(types(normalize({ voiceActivity: { type: 'ACTIVITY_END' } }, 5600)), ['vad.stop']);
});

test('voice activity messages mark speech exactly when the server sends them', () => {
  const normalize = normalizer();
  assert.deepEqual(normalize({ voiceActivity: { type: 'ACTIVITY_START' } }, 50), [{ type: 'vad.start', turnId: 'user-1', inferred: false }]);
  normalize({ serverContent: { inputTranscription: { text: 'hey' } } }, 300);
  assert.deepEqual(normalize({ voiceActivity: { type: 'ACTIVITY_END' } }, 700), [{ type: 'vad.stop', turnId: 'user-1', inferred: false, at: 700 }]);
  normalize({ serverContent: { outputTranscription: { text: 'yo' } } }, 900);
  assert.deepEqual(types(normalize({ voiceActivity: { type: 'ACTIVITY_START' } }, 1000)), ['user.final', 'vad.start']);
  assert.deepEqual(types(normalize({ serverContent: { interrupted: true } }, 1010)), ['interrupted', 'audio.out.end', 'bot.final']);
  assert.deepEqual(types(normalize({ serverContent: { interrupted: true } }, 1020)), [], 'an answer is cut once');
});

test('the end of speech is placed where the server heard it in the audio stream, not when the message arrived', () => {
  const normalize = normalizer();
  normalize({ voiceActivity: { type: 'ACTIVITY_START', audioOffset: '0.200s' } }, 5080);
  const [stop] = normalize({ voiceActivity: { type: 'ACTIVITY_END', audioOffset: '4.640s' } }, 9750);
  assert.equal(stop.type, 'vad.stop');
  assert.equal(Math.round(stop.at), 9520);
});

test('when the microphone stream start is known, the end of speech is measured from it', () => {
  const state = geminiLiveAdapter.createState();
  geminiLiveAdapter.noteMicrophoneStart(state, 600);
  geminiLiveAdapter.normalize({ voiceActivity: { type: 'ACTIVITY_START', audioOffset: '2.000s' } }, state, 3100);
  const [stop] = geminiLiveAdapter.normalize({ voiceActivity: { type: 'ACTIVITY_END', audioOffset: '5.000s' } }, state, 6000);
  assert.equal(stop.at, 5600);
});

test('every audio part of a message is handed to playback', () => {
  const parts = [
    { inlineData: { mimeType: 'audio/pcm;rate=24000', data: 'AAA=' } },
    { text: 'thinking', thought: true },
    { inlineData: { mimeType: 'audio/pcm;rate=24000', data: 'BBB=' } },
  ];
  assert.deepEqual(geminiLiveAdapter.audioChunk({ serverContent: { modelTurn: { parts } } }), ['AAA=', 'BBB=']);
  assert.equal(geminiLiveAdapter.audioChunk({ setupComplete: {} }), null);
});

test('usage is reported per modality, with the thinking counted as text', () => {
  const [usageEvent] = normalizer()({
    usageMetadata: {
      promptTokensDetails: [
        { modality: 'AUDIO', tokenCount: 1000 },
        { modality: 'TEXT', tokenCount: 200 },
      ],
      responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 500 }],
      thoughtsTokenCount: 100,
    },
  });
  assert.deepEqual(usageEvent, {
    type: 'usage',
    usage: { ...NO_TOKENS, inputAudioTokens: 1000, inputTextTokens: 200, outputAudioTokens: 500, outputTextTokens: 100 },
  });
});

test('usage tells the cached part of the input, and the tokens the server counts without naming their kind', () => {
  const [{ usage }] = normalizer()({
    usageMetadata: {
      promptTokenCount: 3889,
      promptTokensDetails: [{ modality: 'TEXT', tokenCount: 943 }],
      toolUsePromptTokenCount: 10,
      cachedContentTokenCount: 640,
      cacheTokensDetails: [
        { modality: 'TEXT', tokenCount: 600 },
        { modality: 'AUDIO', tokenCount: 40 },
      ],
      responseTokenCount: 170,
      responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 52 }],
      thoughtsTokenCount: 44,
      totalTokenCount: 4113,
    },
  });
  assert.deepEqual(usage, {
    inputAudioTokens: 0,
    inputTextTokens: 943,
    inputOtherTokens: 2956,
    cachedAudioTokens: 40,
    cachedTextTokens: 600,
    outputAudioTokens: 52,
    outputTextTokens: 44,
    outputOtherTokens: 118,
  });
});

test('typed text goes in as realtime input', () => {
  assert.deepEqual(geminiLiveAdapter.textMessages('hello', geminiLiveAdapter.createState()), [{ realtimeInput: { text: 'hello' } }]);
});

test('the thinking level field follows the thinking models in the data file', () => {
  const thinkingField = geminiLiveAdapter.fields.find((field) => field.key === 'thinkingLevel');
  assert.deepEqual(thinkingField.showWhen.values, GEMINI_LIVE_DATA.thinkingModels);
  assert.ok(GEMINI_LIVE_DATA.thinkingModels.every((model) => GEMINI_LIVE_DATA.models.includes(model)));
});

test('a thinking model that ends its turn while still working opens work, and idle closes it once', () => {
  const normalize = normalizer();
  normalize({ setupComplete: {} });
  assert.deepEqual(types(normalize({ serverContent: { turnComplete: true, interactionStatus: 'IN_PROGRESS' } }, 100)), ['work.start']);
  assert.deepEqual(types(normalize({ serverContent: { interactionStatus: 'IN_PROGRESS' } }, 200)), []);
  assert.deepEqual(types(normalize({ serverContent: { turnComplete: true, interactionStatus: 'IDLE' } }, 300)), ['work.end']);
  assert.deepEqual(types(normalize({ serverContent: { turnComplete: true, interactionStatus: 'IDLE' } }, 400)), []);
});

test('a resumed connection closes the answer and the thinking the old one left open', () => {
  const normalize = normalizer();
  normalize({ setupComplete: {} });
  normalize({ serverContent: { turnComplete: true, interactionStatus: 'IN_PROGRESS' } }, 100);
  normalize({ serverContent: { outputTranscription: { text: 'The train' } } }, 200);
  assert.deepEqual(types(normalize({ setupComplete: {} }, 300)), ['audio.out.end', 'bot.final', 'work.end', 'state', 'state']);
  assert.deepEqual(
    types(normalize({ serverContent: { turnComplete: true, interactionStatus: 'IN_PROGRESS' } }, 400)),
    ['work.start'],
    'thinking on the new connection shows again',
  );
});

test('a voice activity of a kind this adapter does not know changes nothing', () => {
  const normalize = normalizer();
  assert.deepEqual(normalize({ voiceActivity: { type: 'ACTIVITY_PAUSED' } }, 100), []);
  assert.deepEqual(normalize({ voiceActivity: {} }, 200), []);
});

test('usage with parts left out counts what is there, and an error without words still shows', () => {
  const normalize = normalizer();
  assert.deepEqual(normalize({ usageMetadata: {} }), [{ type: 'usage', usage: NO_TOKENS }]);
  const [{ usage }] = normalize({
    usageMetadata: {
      promptTokensDetails: [{ tokenCount: 7 }, { modality: 'AUDIO' }],
      responseTokensDetails: [{ modality: 'TEXT', tokenCount: 3 }],
      thoughtsTokenCount: 5,
    },
  });
  assert.deepEqual(usage, { ...NO_TOKENS, inputTextTokens: 7, outputTextTokens: 8 }, 'a part with no modality counts as text, and thoughts as output text');
  assert.deepEqual(normalize({ error: {} }), [{ type: 'error', message: 'error.unknown' }]);
  assert.deepEqual(normalize({ error: { message: '' } }), [{ type: 'error', message: 'error.unknown' }]);
});
