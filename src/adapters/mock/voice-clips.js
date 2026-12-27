import { MOCK_SAMPLE_RATE } from './timeline.js';

const CLIP_DIRECTORY = 'mock-voice';

export function mockVoiceClipNames(content) {
  return [
    ...content.dialogue.map((turn, index) => ({ text: turn.bot, fileName: `bot-${index}.m4a` })),
    { text: content.toolScene.bot, fileName: 'tool.m4a' },
    { text: content.toolScene.failedBot, fileName: 'tool-failed.m4a' },
    { text: content.typedReply, fileName: 'typed.m4a' },
  ];
}

async function decodeInBrowser(bytes) {
  const context = new OfflineAudioContext(1, 1, MOCK_SAMPLE_RATE);
  const buffer = await context.decodeAudioData(bytes);
  return buffer.getChannelData(0);
}

export async function loadMockVoice(language, content, { baseUrl, fetchImpl = (...args) => globalThis.fetch(...args), decode = decodeInBrowser } = {}) {
  const clips = new Map();
  await Promise.all(
    mockVoiceClipNames(content).map(async ({ text, fileName }) => {
      const response = await fetchImpl(new URL(`${CLIP_DIRECTORY}/${language}/${fileName}`, baseUrl).href);
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${fileName}`);
      clips.set(text, await decode(await response.arrayBuffer()));
    }),
  );
  return clips;
}
