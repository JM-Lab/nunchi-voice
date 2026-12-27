import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGeminiSetup, geminiLiveAdapter } from '../src/adapters/gemini-live.js';
import { mockVoiceClipNames } from '../src/adapters/mock/voice-clips.js';
import { GEMINI_LIVE_DATA, OUTPUT_SAMPLE_RATE } from '../src/data/engines.js';
import { mockContentFor } from '../src/i18n/mock-content.js';
import { SUPPORTED_LANGUAGES } from '../src/i18n/index.js';
import { defaultSettings } from '../src/lib/fields.js';
import { geminiLiveUrl, requestGeminiToken } from '../src/transports/gemini-url.js';

const OUTPUT_DIR = fileURLToPath(new URL('../src/mock-voice/', import.meta.url));
const CHECK_VOICE_DIR = fileURLToPath(new URL('check-voice/', import.meta.url));
const CHECK_LINES = { yes: 'Yes, please go ahead and look it up for me.', no: 'No, please do not do that, I changed my mind.' };
const SAMPLE_RATE = OUTPUT_SAMPLE_RATE;
const SILENCE_THRESHOLD = 300;
const AAC_BITRATE = '32000';
const MAX_ATTEMPTS = 6;
const TURN_TIMEOUT_MS = 30000;
const LATE_TRANSCRIPT_MS = 2000;
const MIN_HEARD_SHARE = 0.4;
const READER_INSTRUCTIONS =
  'You are a voice actor recording lines. Every user message holds one line between quotes. Always read that line aloud right away, exactly as written, word for word, in a warm, natural, conversational voice. Never reply to it, never add, drop or change a word, and say nothing else.';

const READER_SETUP = buildGeminiSetup({
  ...defaultSettings(geminiLiveAdapter.fields),
  voice: GEMINI_LIVE_DATA.recordingVoice,
  instructions: READER_INSTRUCTIONS,
  inputTranscription: false,
  contextCompression: false,
});

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.error('Set GEMINI_API_KEY to record the mock voice.');
  process.exit(1);
}

function comparable(text) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

async function speak(text) {
  const token = await requestGeminiToken({ apiKey });
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(geminiLiveUrl({ token }));
    socket.binaryType = 'arraybuffer';
    const audioParts = [];
    let transcript = '';
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('timed out'));
    }, TURN_TIMEOUT_MS);
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ setup: READER_SETUP }));
    });
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(typeof event.data === 'string' ? event.data : new TextDecoder().decode(event.data));
      if (message.setupComplete) socket.send(JSON.stringify({ realtimeInput: { text: `Line: "${text}"` } }));
      for (const part of message.serverContent?.modelTurn?.parts ?? []) {
        if (part.inlineData?.data) audioParts.push(Buffer.from(part.inlineData.data, 'base64'));
      }
      transcript += message.serverContent?.outputTranscription?.text ?? '';
      if (message.serverContent?.turnComplete) {
        clearTimeout(timer);
        setTimeout(() => {
          socket.close();
          resolve({ pcm: Buffer.concat(audioParts), transcript });
        }, LATE_TRANSCRIPT_MS);
      }
    });
    socket.addEventListener('close', (event) => {
      clearTimeout(timer);
      if (event.code !== 1000 && event.code !== 1005) reject(new Error(`closed ${event.code} ${event.reason}`));
    });
  });
}

function wavFile(pcm) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function trimSilence(pcm) {
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
  let start = 0;
  let end = samples.length;
  while (start < end && Math.abs(samples[start]) < SILENCE_THRESHOLD) start += 1;
  while (end > start && Math.abs(samples[end - 1]) < SILENCE_THRESHOLD) end -= 1;
  return pcm.subarray(start * 2, end * 2);
}

function readsAsLine(transcript, text) {
  const heard = comparable(transcript);
  const expected = comparable(text);
  return heard.length >= expected.length * MIN_HEARD_SHARE && expected.startsWith(heard);
}

async function record(text, outputPath) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const { pcm, transcript } = await speak(text);
    if (readsAsLine(transcript, text)) {
      const workDir = mkdtempSync(join(tmpdir(), 'mock-voice-'));
      const wavPath = join(workDir, 'clip.wav');
      writeFileSync(wavPath, wavFile(trimSilence(pcm)));
      execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', AAC_BITRATE, wavPath, outputPath]);
      rmSync(workDir, { recursive: true });
      console.log(`ok   ${outputPath} (${(pcm.length / 2 / SAMPLE_RATE).toFixed(1)}s)`);
      return;
    }
    console.log(`retry ${attempt}: heard "${transcript}" (${(pcm.length / 2 / SAMPLE_RATE).toFixed(1)}s of audio)`);
  }
  throw new Error(`could not get an exact reading of "${text}"`);
}

async function recordOnce(text, outputPath) {
  if (existsSync(outputPath) && !process.argv.includes('--again')) return;
  await record(text, outputPath);
}

mkdirSync(CHECK_VOICE_DIR, { recursive: true });
for (const [name, text] of Object.entries(CHECK_LINES)) await recordOnce(text, join(CHECK_VOICE_DIR, `${name}.m4a`));

for (const language of SUPPORTED_LANGUAGES) {
  const content = mockContentFor(language);
  mkdirSync(join(OUTPUT_DIR, language), { recursive: true });
  for (const { text, fileName } of mockVoiceClipNames(content)) await recordOnce(text, join(OUTPUT_DIR, language, fileName));
}
