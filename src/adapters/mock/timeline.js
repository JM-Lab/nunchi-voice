import { OUTPUT_SAMPLE_RATE } from '../../data/engines.js';
import { encodePcm16Base64 } from '../../lib/pcm.js';

const MOCK_LATENCIES_MS = [640, 880, 520, 760, 690];
export const MOCK_WORD_MS = 230;
export const MOCK_TURN_GAP_MS = 1600;
export const MOCK_SAMPLE_RATE = OUTPUT_SAMPLE_RATE;

const PITCH_VARIANTS_HZ = [118, 136, 152, 128, 144];
const HARMONIC_GAINS = [1, 0.5, 0.25];
const MOCK_VOICE_LEVEL = 0.22;
const wordAudioCache = new Map();

export function wordPieces(text) {
  const words = text.split(' ').filter(Boolean);
  return words.map((word, index) => (index < words.length - 1 ? `${word} ` : word));
}

export function groupPieces(pieces, groupSize) {
  const groups = [];
  for (let i = 0; i < pieces.length; i += groupSize) groups.push(pieces.slice(i, i + groupSize).join(''));
  return groups;
}

export function speakingMs(text) {
  return Math.max(900, text.length * 85);
}

export function latencyForTurn(turnIndex) {
  return MOCK_LATENCIES_MS[turnIndex % MOCK_LATENCIES_MS.length];
}

export function startingAt(entries, startMs) {
  return entries.map((entry) => ({ ...entry, delayMs: entry.delayMs - startMs }));
}

export function turnEntries({ kept = [], answer = [], cutEntries = [] }) {
  const turn = { cutEntries };
  return [...kept.map((entry) => ({ ...entry, turn })), ...answer.map((entry) => ({ ...entry, turn, isAnswer: true }))];
}

export function cutWordCount(text) {
  return Math.max(1, Math.floor(wordPieces(text).length / 2));
}

function synthesizeWord(pitchHz) {
  const sampleCount = Math.round((MOCK_SAMPLE_RATE * MOCK_WORD_MS) / 1000);
  const samples = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const seconds = i / MOCK_SAMPLE_RATE;
    const envelope = Math.sin((Math.PI * i) / sampleCount) ** 2;
    const voice = HARMONIC_GAINS.reduce((sum, gain, harmonic) => sum + gain * Math.sin(2 * Math.PI * pitchHz * (harmonic + 1) * seconds), 0);
    samples[i] = MOCK_VOICE_LEVEL * envelope * voice;
  }
  return encodePcm16Base64(samples);
}

export function mockWordAudio(wordIndex) {
  const pitchHz = PITCH_VARIANTS_HZ[wordIndex % PITCH_VARIANTS_HZ.length];
  if (!wordAudioCache.has(pitchHz)) wordAudioCache.set(pitchHz, synthesizeWord(pitchHz));
  return wordAudioCache.get(pitchHz);
}

function toneWords(pieces) {
  return pieces.map((piece, index) => ({ piece, audio: mockWordAudio(index), offsetMs: index * MOCK_WORD_MS, durationMs: MOCK_WORD_MS }));
}

function recordedWords(pieces, samples) {
  const totalWeight = pieces.reduce((sum, piece) => sum + piece.length, 0);
  let weightSoFar = 0;
  return pieces.map((piece) => {
    const startSample = Math.round((weightSoFar / totalWeight) * samples.length);
    weightSoFar += piece.length;
    const endSample = Math.round((weightSoFar / totalWeight) * samples.length);
    return {
      piece,
      audio: encodePcm16Base64(samples.subarray(startSample, endSample)),
      offsetMs: (startSample / MOCK_SAMPLE_RATE) * 1000,
      durationMs: ((endSample - startSample) / MOCK_SAMPLE_RATE) * 1000,
    };
  });
}

export function spokenWords(text, voice, spokenCount = Infinity) {
  const pieces = wordPieces(text);
  const samples = voice?.get(text);
  const words = (samples ? recordedWords(pieces, samples) : toneWords(pieces)).slice(0, spokenCount);
  const last = words.at(-1);
  return { words, durationMs: last ? last.offsetMs + last.durationMs : 0 };
}
