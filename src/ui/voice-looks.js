const RIPPLE_REACH = 1.5;
const RIPPLE_OPACITY = 0.55;
const RIPPLE_WIDTH = { base: 1, fresh: 3 };
const GLOW = { reach: 1.8, base: 0.1, energy: 0.3 };
const RING_OPACITY = { quiet: 0.55, energy: 0.45 };
const SPIN_DIRECTION = { model: 1, user: -1 };
const WAVE_REACH = 0.22;
const BREATH_PERIOD_MS = 4200;
const BREATH_DEPTH = 0.035;
const SPIN_MS_PER_TURN = 24000;
const LAYERED_RINGS = [
  { reach: 1, gain: 1, alpha: 0.95, width: 2.6, lag: 0 },
  { reach: 1.07, gain: 0.7, alpha: 0.45, width: 1.6, lag: 0.12 },
  { reach: 1.15, gain: 0.45, alpha: 0.2, width: 1.2, lag: 0.24 },
];
const SINGLE_RING = [{ reach: 1, gain: 0.8, alpha: 0.9, width: 2.2, lag: 0 }];
const CHANNEL_KINDS = ['model', 'user'];

const FLAME_CENTER = { x: 60, y: 58 };
const FLAME_UNITS_PER_MODEL_RADIUS = 86;
const FLAME_OUTLINE = {
  model: { scale: 1, lift: 0, phase: 0, width: 2.2, widthEnergy: 2.2, alpha: 0.5 },
  user: { scale: 0.72, lift: 8, phase: 1.3, width: 2, widthEnergy: 2.2, alpha: 0.4 },
};
const MOUTH = {
  centerY: 76,
  spread: 1.1,
  maxHeight: 20,
  width: 3.6,
  bars: [
    { x: 48, rest: 2.6, band: 4 },
    { x: 54, rest: 7.9, band: 1 },
    { x: 60, rest: 4.8, band: 2 },
    { x: 66, rest: 11.3, band: 0 },
    { x: 72, rest: 3.4, band: 3 },
  ],
};

export const MOUTH_BAND_COUNT = MOUTH.bars.length;

function withAlpha(rgbColor, alpha) {
  const channels = rgbColor.match(/[\d.]+/g)?.slice(0, 3) ?? ['0', '0', '0'];
  return `rgba(${channels.join(', ')}, ${alpha})`;
}

function breathOf(now, energy) {
  return 1 + BREATH_DEPTH * (1 - energy) * Math.sin((now / BREATH_PERIOD_MS) * Math.PI * 2);
}

function traceRing(drawing, { centerX, centerY, radius, ring, gain, reach, spin }) {
  const points = [...ring].map((value, index) => {
    const angle = (index / ring.length) * Math.PI * 2 + spin;
    const distance = radius + value * gain * reach;
    return [centerX + Math.cos(angle) * distance, centerY + Math.sin(angle) * distance];
  });
  const midpoint = (first, second) => [(first[0] + second[0]) / 2, (first[1] + second[1]) / 2];
  const start = midpoint(points.at(-1), points[0]);
  drawing.beginPath();
  drawing.moveTo(start[0], start[1]);
  points.forEach((point, index) => {
    const end = midpoint(point, points[(index + 1) % points.length]);
    drawing.quadraticCurveTo(point[0], point[1], end[0], end[1]);
  });
  drawing.closePath();
}

function traceFlame(drawing, seconds, energy) {
  const sway = 3 * Math.sin(seconds * 2.1) + 1.6 * Math.sin(seconds * 5.3) + energy * 4 * Math.sin(seconds * 11);
  const lift = energy * 11 + 2 * Math.sin(seconds * 3.7);
  const smallSway = 1.6 * Math.sin(seconds * 4.4 + 1) + energy * 2.5 * Math.sin(seconds * 13 + 2);
  const smallLift = energy * 6 + 1.4 * Math.sin(seconds * 6.1);
  const bulge = 1.2 * Math.sin(seconds * 1.3) + energy * 1.5;
  const tip = [78 + sway, 13 - lift];
  drawing.beginPath();
  drawing.moveTo(tip[0], tip[1]);
  drawing.bezierCurveTo(72 + sway * 0.55, 30 - lift * 0.45, 90 + bulge, 46, 90 + bulge, 70);
  drawing.bezierCurveTo(90 + bulge, 87, 77, 101, 60, 101);
  drawing.bezierCurveTo(43, 101, 30 - bulge, 87, 30 - bulge, 70);
  drawing.bezierCurveTo(30 - bulge, 57, 40, 51, 46 + smallSway, 41 - smallLift);
  drawing.bezierCurveTo(47 + smallSway * 0.4, 48, 51, 53, 56, 55);
  drawing.bezierCurveTo(52 + sway * 0.25, 40, 62 + sway * 0.5, 22 - lift * 0.5, tip[0], tip[1]);
  drawing.closePath();
}

function inFlameUnits(drawing, scene, unitScale, paint) {
  drawing.save();
  drawing.translate(scene.geometry.centerX, scene.geometry.centerY);
  drawing.scale(unitScale, unitScale);
  drawing.translate(-FLAME_CENTER.x, -FLAME_CENTER.y);
  paint();
  drawing.restore();
}

function paintGlow(drawing, scene) {
  const { geometry, colors, levels } = scene;
  const glowRadius = Math.min(geometry.radius.model * GLOW.reach, geometry.size / 2);
  const glow = drawing.createRadialGradient(geometry.centerX, geometry.centerY, 0, geometry.centerX, geometry.centerY, glowRadius);
  glow.addColorStop(0, withAlpha(colors.model, GLOW.base + GLOW.energy * levels.model.energy));
  glow.addColorStop(1, withAlpha(colors.model, 0));
  drawing.fillStyle = glow;
  drawing.fillRect(0, 0, geometry.width, geometry.height);
}

function paintRipples(drawing, scene) {
  const { geometry, colors } = scene;
  const canvasEdge = geometry.size / 2;
  for (const ripple of scene.ripples) {
    const startRadius = geometry.radius[ripple.kind];
    const rippleRadius = startRadius * (1 + ripple.progress * RIPPLE_REACH);
    const fade = Math.max(0, (canvasEdge - rippleRadius) / (canvasEdge - startRadius));
    drawing.strokeStyle = withAlpha(colors[ripple.kind], RIPPLE_OPACITY * ripple.strength * fade);
    drawing.lineWidth = (RIPPLE_WIDTH.base + RIPPLE_WIDTH.fresh * fade) * geometry.scale;
    drawing.beginPath();
    drawing.arc(geometry.centerX, geometry.centerY, rippleRadius, 0, Math.PI * 2);
    drawing.stroke();
  }
}

function paintRings(drawing, scene, layers) {
  const { geometry, colors, now } = scene;
  for (const kind of CHANNEL_KINDS) {
    const { ring, energy } = scene.levels[kind];
    const breath = breathOf(now, energy);
    const spin = (now / SPIN_MS_PER_TURN) * Math.PI * 2 * SPIN_DIRECTION[kind];
    for (const layer of layers) {
      traceRing(drawing, {
        centerX: geometry.centerX,
        centerY: geometry.centerY,
        radius: geometry.radius[kind] * breath * layer.reach,
        ring,
        gain: layer.gain,
        reach: geometry.size * WAVE_REACH,
        spin: spin + layer.lag,
      });
      drawing.strokeStyle = withAlpha(colors[kind], layer.alpha * (RING_OPACITY.quiet + RING_OPACITY.energy * energy));
      drawing.lineWidth = layer.width * geometry.scale;
      drawing.stroke();
    }
  }
}

function paintFlameOutlines(drawing, scene, unitScale) {
  const seconds = scene.now / 1000;
  for (const kind of CHANNEL_KINDS) {
    const outline = FLAME_OUTLINE[kind];
    const { energy } = scene.levels[kind];
    const outlineScale = unitScale * outline.scale * (kind === 'model' ? breathOf(scene.now, energy) : 1);
    inFlameUnits(drawing, scene, outlineScale, () => {
      drawing.translate(0, outline.lift);
      traceFlame(drawing, seconds + outline.phase, energy);
      drawing.strokeStyle = withAlpha(scene.colors[kind], outline.alpha + (1 - outline.alpha) * energy);
      drawing.lineWidth = ((outline.width + outline.widthEnergy * energy) * scene.geometry.scale) / outlineScale;
      drawing.lineJoin = 'round';
      drawing.stroke();
    });
  }
}

function paintMouth(drawing, scene, unitScale) {
  const { bands, energy } = scene.levels.model;
  inFlameUnits(drawing, scene, unitScale, () => {
    drawing.strokeStyle = withAlpha(scene.colors.model, 1);
    drawing.lineWidth = MOUTH.width;
    drawing.lineCap = 'round';
    for (const bar of MOUTH.bars) {
      const barHeight = Math.min(MOUTH.maxHeight, bar.rest * (1 - energy * 0.4) + bands[bar.band] * MOUTH.maxHeight);
      const barX = FLAME_CENTER.x + (bar.x - FLAME_CENTER.x) * MOUTH.spread;
      drawing.beginPath();
      drawing.moveTo(barX, MOUTH.centerY - barHeight / 2);
      drawing.lineTo(barX, MOUTH.centerY + barHeight / 2);
      drawing.stroke();
    }
  });
}

export const VOICE_LOOKS = {
  flame: {
    radius: { model: 0.3, user: 0.22 },
    paint(drawing, scene) {
      const unitScale = scene.geometry.radius.model / FLAME_UNITS_PER_MODEL_RADIUS;
      paintGlow(drawing, scene);
      paintRipples(drawing, scene);
      paintRings(drawing, scene, SINGLE_RING);
      paintFlameOutlines(drawing, scene, unitScale);
      paintMouth(drawing, scene, unitScale);
    },
  },
  rings: {
    radius: { model: 0.23, user: 0.12 },
    paint(drawing, scene) {
      paintGlow(drawing, scene);
      paintRipples(drawing, scene);
      paintRings(drawing, scene, LAYERED_RINGS);
    },
  },
};

export const DEFAULT_VOICE_LOOK = 'flame';
