export const DEFAULT_PRESETS = [
  {
    id: 'agent',
    common: { silenceDurationMs: 700 },
    engines: {},
  },
  {
    id: 'quick',
    common: { silenceDurationMs: 400 },
    engines: {
      'openai-realtime': { turnDetection: 'semantic_vad', eagerness: 'high' },
      'openai-live': { speechEagerness: 'high' },
      'gemini-live': { endSensitivity: 'high' },
    },
  },
  {
    id: 'patient',
    common: { silenceDurationMs: 1200 },
    engines: {
      'openai-realtime': { turnDetection: 'semantic_vad', eagerness: 'low' },
      'openai-live': { speechEagerness: 'low' },
      'gemini-live': { endSensitivity: 'low' },
    },
  },
  {
    id: 'noisy',
    common: {},
    engines: {
      'openai-realtime': { vadThreshold: 0.7, noiseReduction: 'far_field' },
      'gemini-live': { startSensitivity: 'low' },
    },
  },
  {
    id: 'interpreter',
    common: {},
    engines: {
      'openai-realtime': { reasoningEffort: 'minimal' },
    },
  },
];
