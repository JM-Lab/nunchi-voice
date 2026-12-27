import { meterFraction, rmsOf, toDecibels } from '../lib/level.js';
import { bandLevels, createRippleField, easeToward, mirroredRing } from '../lib/voice-visual.js';
import { fitCanvas } from './canvas.js';
import { DEFAULT_VOICE_LOOK, MOUTH_BAND_COUNT, VOICE_LOOKS } from './voice-looks.js';

const RING_POINTS = 96;
const SILENT_RING = new Float32Array(RING_POINTS);
const SILENT_BANDS = new Float32Array(MOUTH_BAND_COUNT);
const RING_SMOOTHING = 0.35;
const BAND_SMOOTHING = 0.3;
const BAND_RANGE = { floor: 0.3, span: 0.5 };
const SPEECH_SPECTRUM_FRACTION = 0.2;
const ENERGY_SMOOTHING = 0.18;
const ACTIVE_DECIBELS = -45;
const RIPPLES = { lifeMs: 1600, onsetDecibels: -38, minGapMs: 260 };
const CHANNEL_KINDS = ['model', 'user'];

function createChannel() {
  const levels = {
    source: null,
    scratch: null,
    spectrum: null,
    ring: new Float32Array(RING_POINTS),
    bands: new Float32Array(MOUTH_BAND_COUNT),
    energy: 0,
    decibels: -Infinity,
    activeAt: -Infinity,
  };
  return {
    levels,
    attach: (source) => {
      levels.source = source;
      levels.scratch = new Float32Array(source.analyser.fftSize);
      levels.spectrum = source.analyser.getByteFrequencyData ? new Uint8Array(source.analyser.frequencyBinCount ?? source.analyser.fftSize / 2) : null;
    },
    detach: () => {
      levels.source = null;
      levels.decibels = -Infinity;
    },
  };
}

function readBands(levels) {
  if (!levels.spectrum) return SILENT_BANDS;
  levels.source.analyser.getByteFrequencyData(levels.spectrum);
  return bandLevels(levels.spectrum, MOUTH_BAND_COUNT, SPEECH_SPECTRUM_FRACTION).map((band) =>
    Math.min(1, Math.max(0, (band - BAND_RANGE.floor) / BAND_RANGE.span)),
  );
}

function readLevels(levels, now) {
  if (!levels.source) {
    easeToward(levels.ring, SILENT_RING, RING_SMOOTHING);
    easeToward(levels.bands, SILENT_BANDS, BAND_SMOOTHING);
    levels.energy += (0 - levels.energy) * ENERGY_SMOOTHING;
    return;
  }
  levels.source.analyser.getFloatTimeDomainData(levels.scratch);
  levels.decibels = toDecibels(rmsOf(levels.scratch));
  if (levels.decibels > ACTIVE_DECIBELS) levels.activeAt = now;
  easeToward(levels.ring, mirroredRing(levels.scratch, RING_POINTS), RING_SMOOTHING);
  easeToward(levels.bands, readBands(levels), BAND_SMOOTHING);
  levels.energy += (meterFraction(levels.decibels) - levels.energy) * ENERGY_SMOOTHING;
}

export function createVoiceCanvas(canvas, colorSources, { look = DEFAULT_VOICE_LOOK } = {}) {
  const drawing = canvas.getContext('2d');
  const channels = { model: createChannel(), user: createChannel() };
  const ripples = createRippleField(RIPPLES);
  const chosenLook = VOICE_LOOKS[look] ?? VOICE_LOOKS[DEFAULT_VOICE_LOOK];

  function draw(now) {
    const { width, height, scale } = fitCanvas(canvas);
    const size = Math.min(width, height);
    const geometry = {
      width,
      height,
      scale,
      size,
      centerX: width / 2,
      centerY: height / 2,
      radius: { model: size * chosenLook.radius.model, user: size * chosenLook.radius.user },
    };
    const colors = { model: getComputedStyle(colorSources.model).color, user: getComputedStyle(colorSources.user).color };
    for (const kind of CHANNEL_KINDS) {
      readLevels(channels[kind].levels, now);
      ripples.feed(kind, channels[kind].levels.decibels, now);
    }
    drawing.clearRect(0, 0, width, height);
    chosenLook.paint(drawing, {
      geometry,
      colors,
      now,
      ripples: ripples.active(now),
      levels: { model: channels.model.levels, user: channels.user.levels },
    });
  }

  return {
    draw,
    modelChannel: channels.model,
    micChannel: channels.user,
    lastActiveAt: (kind) => channels[kind].levels.activeAt,
  };
}
