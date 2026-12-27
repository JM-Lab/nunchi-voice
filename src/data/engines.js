export const PRICE_TABLE_DATE = '2026-12-22';
export const OUTPUT_SAMPLE_RATE = 24000;

export const LANGUAGE_CODES = ['', 'ko', 'en-US', 'en-GB', 'ja', 'zh-Hans', 'zh-Hant', 'es', 'fr', 'de', 'pt-BR', 'vi', 'th', 'id', 'hi'];

export const OPENAI_REALTIME_DATA = {
  models: ['gpt-realtime-2.1', 'gpt-realtime-2.1-mini'],
  voices: ['marin', 'cedar', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse'],
  transcriptionModels: ['gpt-transcribe', 'gpt-realtime-whisper', 'gpt-4o-transcribe', 'whisper-1'],
  languageListTranscriptionModels: ['gpt-transcribe', 'gpt-live-transcribe'],
};

export const OPENAI_LIVE_DATA = {
  models: ['gpt-live-1.2', 'gpt-live-1.1', 'gpt-live-1'],
  delegationModel: 'gpt-6-luna',
  delegateWords: { default: 'Delegate to the backend', 'gpt-live-1': 'Generate <|SpawnThinking|>' },
  voices: [
    'marin', 'cedar', 'noeul', 'sandeul', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse',
    'gleam', 'meridian', 'delta', 'cinder', 'beacon', 'halo', 'vesper', 'pearl', 'quartz', 'ripple', 'aabha', 'willow', 'stone',
    'harema', 'shida', 'bailin', 'tanyang', 'nira', 'yomna', 'nader', 'nuri', 'juni', 'flitz', 'brise', 'sillage',
    'calandria', 'compas', 'hornero', 'luciernaga', 'destello', 'senda', 'lino', 'bossa', 'tempo', 'yaz', 'orkun',
  ],
};

export const GEMINI_LIVE_DATA = {
  models: ['gemini-4-live', 'gemini-live-1', 'gemini-3.8-live', 'gemini-3.8-live-extended-thinking'],
  thinkingModels: ['gemini-4-live', 'gemini-live-1', 'gemini-3.8-live-extended-thinking'],
  requiredThinkingLevels: { 'gemini-3.8-live-extended-thinking': 'low' },
  voices: [
    'Kore', 'Puck', 'Charon', 'Zephyr', 'Fenrir', 'Leda', 'Orus', 'Aoede', 'Callirrhoe', 'Autonoe',
    'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar',
    'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
  ],
  inputSampleRate: 16000,
  recordingVoice: 'Kore',
};

export const MODEL_PRICES = {
  'gpt-realtime-2.1': { audioInputPerMillion: 32, audioOutputPerMillion: 64, textInputPerMillion: 4, textOutputPerMillion: 24, cachedAudioInputPerMillion: 0.4, cachedTextInputPerMillion: 0.4 },
  'gpt-realtime-2.1-mini': { audioInputPerMillion: 10, audioOutputPerMillion: 20, textInputPerMillion: 0.6, textOutputPerMillion: 2.4, cachedAudioInputPerMillion: 0.3, cachedTextInputPerMillion: 0.06 },
  'gpt-live-1.2': { activePerMinute: 0.05, standbyPerMinute: 0.02, minimumBilledSeconds: 15 },
  'gpt-live-1.1': { activePerMinute: 0.05, standbyPerMinute: 0.02, minimumBilledSeconds: 15 },
  'gpt-live-1': { activePerMinute: 0.05, standbyPerMinute: 0.02, minimumBilledSeconds: 15 },
  'gemini-4-live': { audioInputPerMillion: 3, textInputPerMillion: 0.75, audioOutputPerMillion: 12, textOutputPerMillion: 4.5 },
  'gemini-live-1': { audioInputPerMillion: 3, textInputPerMillion: 0.75, audioOutputPerMillion: 12, textOutputPerMillion: 4.5 },
  'gemini-3.8-live': { audioInputPerMillion: 3, textInputPerMillion: 0.75, audioOutputPerMillion: 12, textOutputPerMillion: 4.5 },
};
