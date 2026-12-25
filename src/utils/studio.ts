import chroma from 'chroma-js';

import { rybToHue } from './ryb';

export type StudioTool = 'shading' | 'values' | 'scene';

export type ShadingPreset = 'warm' | 'cool' | 'overcast' | 'night' | 'stylized';

export const SHADING_PRESETS: readonly ShadingPreset[] = [
  'warm',
  'cool',
  'overcast',
  'night',
  'stylized',
];

export const LIGHT_COLORS: Record<ShadingPreset, string> = {
  warm: '#ffe4b5',
  cool: '#c4deff',
  overcast: '#e1e6ef',
  night: '#829eff',
  stylized: '#ffb27a',
};

/** Color of the light that comes from all around, away from the lamp */
export const SKY_COLORS: Record<ShadingPreset, string> = {
  warm: '#b9b4e0',
  cool: '#dcc6b2',
  overcast: '#c6ccd8',
  night: '#8f8cd0',
  stylized: '#b39ae6',
};

export type SceneLight = 'original' | 'sunset' | 'night' | 'morning' | 'overcast';

export const SCENE_LIGHTS: readonly SceneLight[] = [
  'original',
  'sunset',
  'night',
  'morning',
  'overcast',
];

export type StudioSource =
  | { kind: 'shading'; preset: ShadingPreset | 'custom' }
  | { kind: 'values' }
  | { kind: 'scene'; light: SceneLight };

/** A palette generated in the Studio tab, kept open in Color until changed */
export interface StudioPalette {
  colors: string[];
  base: string;
  source: StudioSource;
}

export interface ShadingTone {
  /** +4 (brightest highlight) down to 0 (base) down to -4 (deepest occlusion) */
  step: number;
  hex: string;
  /** OKLab lightness as integer 0..100 */
  lightness: number;
  /** Pure neutral gray matching OKLab lightness */
  grayHex: string;
}

export interface ValuePoint {
  index: number;
  hex: string;
  grayHex: string;
  lightness: number;
  colliding: boolean;
}

export interface ValueAnalysis {
  points: ValuePoint[];
  minGap: number;
  cluster: { indices: number[]; minL: number; maxL: number } | null;
  status: 'good' | 'close' | 'crowded';
}

interface PresetParams {
  shadowRyb: number;
  shiftScale: number;
  lightChromaFade: number;
  shadowChromaBoost: number;
  darkBias: number;
}

const PRESET_PARAMS: Record<ShadingPreset, PresetParams> = {
  warm: {
    shadowRyb: 272,
    shiftScale: 1.0,
    lightChromaFade: 0.52,
    shadowChromaBoost: 0.14,
    darkBias: 0,
  },
  cool: {
    shadowRyb: 35,
    shiftScale: 0.95,
    lightChromaFade: 0.56,
    shadowChromaBoost: 0.1,
    darkBias: 0,
  },
  overcast: {
    shadowRyb: 255,
    shiftScale: 0.35,
    lightChromaFade: 0.58,
    shadowChromaBoost: -0.08,
    darkBias: -0.02,
  },
  night: {
    shadowRyb: 268,
    shiftScale: 1.15,
    lightChromaFade: 0.6,
    shadowChromaBoost: 0.08,
    darkBias: 0.08,
  },
  stylized: {
    shadowRyb: 280,
    shiftScale: 1.45,
    lightChromaFade: 0.36,
    shadowChromaBoost: 0.24,
    darkBias: 0.02,
  },
};

const SHADING_STEPS = [4, 3, 2, 1, 0, -1, -2, -3, -4] as const;
const COLLISION_GAP = 9;

const SCENE_LIGHT_HEX: Record<Exclude<SceneLight, 'original'>, string> = {
  sunset: '#ff8c42',
  night: '#2a4494',
  morning: '#8fd3f4',
  overcast: '#8d96a6',
};

const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);
const clamp01 = (n: number) => clamp(n, 0, 1);

/** Shortest signed angle delta on a 360° circle */
function deltaAngle(from: number, to: number): number {
  return ((to - from + 540) % 360) - 180;
}

/** Perceptual lightness L (0..1) in OKLab */
export function oklabLightness(hex: string): number {
  return clamp01(chroma(hex).oklab()[0]);
}

/** Neutral gray with the same OKLab lightness */
export function oklabGray(hex: string): string {
  return chroma.oklab(oklabLightness(hex), 0, 0).hex();
}

/** Step marker: +4..+1, Base, -1..-4 */
export function shadingStepLabel(step: number): string {
  if (step === 0) return 'Base';
  return step > 0 ? `+${step}` : String(step);
}

/**
 * Generates a 9-tone painter's shading ramp: 4 highlights, the illuminated base color, and 4 shadows.
 * Mix the lamp tint in OKLab and turn shadows toward the preset ambient hue.
 */
export function generateShadingRamp(
  baseHex: string,
  preset: ShadingPreset = 'warm',
  hueShift = 0.65,
  contrast = 0.7,
  { light = LIGHT_COLORS[preset], ambient = 0.3, size = 0.65 } = {},
): ShadingTone[] {
  const baseColor = chroma(baseHex);
  const params = PRESET_PARAMS[preset];
  const spread = 0.45 + clamp01(contrast) * 0.55;
  const L0 = clamp01(baseColor.oklab()[0]);
  const softness = clamp01(size);
  const fill = clamp01(ambient);
  const [lampL, lightA, lightB] = chroma(light).oklab();
  const lampChroma = Math.hypot(lightA, lightB);
  // Cap saturated lamps so complementary colors still have intermediate tones.
  const maxChroma = 0.22;
  const lampScale = maxChroma / Math.max(maxChroma, lampChroma);
  const lampStrength = clamp01(lampChroma / maxChroma);
  const [, baseC, baseHue] = baseColor.oklch();
  const hue = Number.isFinite(baseHue) ? baseHue : 0;
  const shift = clamp01(hueShift) * params.shiftScale;
  // A broad source wraps into the midtones. Bounced color follows the ambient slider.
  const direct = clamp01(shift * (0.5 + 0.65 * softness + 0.25 * fill));
  const bounce = clamp01(shift * fill * (0.44 + 0.7 * softness));
  const shadowHue = chroma.hsv(rybToHue(params.shadowRyb), 0.85, 0.85).oklch()[2];
  const shadowTurn = clamp(deltaAngle(hue, shadowHue), -38, 38) * shift;
  // A dark lamp gives less headroom, while ambient light lifts the shadow floor.
  const Lmax = L0 + (1 - L0) * spread * lampL;
  const Lmin =
    L0 * clamp01(1 - (spread + params.darkBias) * (1 - 0.7 * fill) * (1 - 0.15 * softness));

  // Keep the source on the wheel. Light the middle tone and blend out to both ends.
  const middleTint = 0.16 * direct + 0.18 * bounce;
  const middleL = L0 + (Lmax - L0) * fill * (0.1 + 0.06 * softness);

  return SHADING_STEPS.map((step) => {
    const isLight = step >= 0;
    const t = Math.abs(step) / 4;
    const L = isLight
      ? middleL + (Lmax - middleL) * t ** (0.8 + 0.25 * softness)
      : middleL - (middleL - Lmin) * t ** (0.8 + 0.35 * softness);
    const C = isLight
      ? baseC * (1 - params.lightChromaFade * t)
      : baseC * (1 + params.shadowChromaBoost * Math.sin(t * Math.PI) - 0.35 * t * t);
    const angle = ((hue + (isLight ? 0 : shadowTurn * t * (1 - fill * 0.45))) * Math.PI) / 180;
    const sideTint = isLight ? direct * t ** (1.35 - 0.35 * softness) : bounce * t ** 0.6;
    const tint = sideTint + middleTint * Math.max(0, 1 - 2 * t) * (isLight ? 1 : fill);
    // Mix the two colors at the tone's target lightness, even on a bright base.
    const local = C * (1 - lampStrength * tint);
    const a = local * Math.cos(angle) + lightA * lampScale * tint;
    const b = local * Math.sin(angle) + lightB * lampScale * tint;
    // Preserve hue and lightness by reducing chroma before converting to sRGB.
    let color = chroma.oklab(L, a, b);
    if (color.clipped()) {
      let low = 0,
        high = 1;
      for (let i = 0; i < 8; i++) {
        const mid = (low + high) / 2;
        if (chroma.oklab(L, a * mid, b * mid).clipped()) high = mid;
        else low = mid;
      }
      color = chroma.oklab(L, a * low, b * low);
    }
    const hex = color.hex();

    return {
      step,
      hex,
      lightness: Math.round(oklabLightness(hex) * 100),
      grayHex: oklabGray(hex),
    };
  });
}

/**
 * Naive 9-tone ramp that only shifts HSV saturation/value straight toward white and black,
 * with zero hue shift. Used to visually compare against the hue-shifted ramp.
 */
export function generateMuddyRamp(baseHex: string, contrast = 0.7): string[] {
  const baseColor = chroma(baseHex);
  const canonicalBase = baseColor.hex();
  const [hRaw, s0, v0] = baseColor.hsv();
  const h = Number.isNaN(hRaw) ? 0 : hRaw;
  const spread = 0.45 + clamp01(contrast) * 0.55;

  return SHADING_STEPS.map((step) => {
    if (step === 0) return canonicalBase;
    const t = Math.abs(step) / 4;
    if (step > 0) {
      const s = Math.max(0, s0 * (1 - t * spread * 0.85));
      const v = Math.min(1, v0 + (1 - v0) * t * spread);
      return chroma.hsv(h, s, v).hex();
    }
    const s = Math.min(1, s0 + (1 - s0) * t * 0.15 * spread);
    const v = Math.max(0.08, v0 * (1 - t * spread * 0.78));
    return chroma.hsv(h, s, v).hex();
  });
}

/**
 * Checks OKLab lightness separation across a palette so artists catch colors that merge
 * together when viewed in grayscale.
 */
export function analyzeValues(colors: string[]): ValueAnalysis {
  const points: ValuePoint[] = colors.map((hex, index) => ({
    index,
    hex: chroma(hex).hex(),
    grayHex: oklabGray(hex),
    lightness: Math.round(oklabLightness(hex) * 100),
    colliding: false,
  }));

  if (points.length < 2) {
    return { points, minGap: 100, cluster: null, status: 'good' };
  }

  const sorted = [...points].sort((a, b) => a.lightness - b.lightness);
  let minGap = 100;
  for (let i = 1; i < sorted.length; i++) {
    minGap = Math.min(minGap, sorted[i].lightness - sorted[i - 1].lightness);
  }

  const groups: ValuePoint[][] = [];
  let current: ValuePoint[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].lightness - sorted[i - 1].lightness < COLLISION_GAP) {
      current.push(sorted[i]);
    } else {
      if (current.length >= 2) groups.push(current);
      current = [sorted[i]];
    }
  }
  if (current.length >= 2) groups.push(current);

  const collidingIndices = new Set<number>();
  let largest: ValuePoint[] | null = null;
  for (const g of groups) {
    for (const pt of g) collidingIndices.add(pt.index);
    if (!largest || g.length > largest.length) largest = g;
  }

  for (const pt of points) {
    pt.colliding = collidingIndices.has(pt.index);
  }

  const cluster = largest
    ? {
        indices: largest.map((p) => p.index),
        minL: largest[0].lightness,
        maxL: largest[largest.length - 1].lightness,
      }
    : null;

  const status = !cluster ? 'good' : cluster.indices.length >= 3 ? 'crowded' : 'close';
  return { points, minGap, cluster, status };
}

/**
 * Redistributes a palette's OKLab lightness evenly from 86% down to 24% while keeping each
 * color's hue character, producing clear value separation in grayscale.
 */
export function balancePaletteValues(colors: string[]): string[] {
  const n = colors.length;
  if (n <= 1) return colors.map((c) => chroma(c).hex());

  const indexed = colors.map((hex, index) => ({
    index,
    hex: chroma(hex).hex(),
    L: oklabLightness(hex),
  }));
  indexed.sort((a, b) => b.L - a.L);

  const topL = 0.86;
  const bottomL = 0.24;

  return indexed.map((entry, rank) => {
    const t = rank / (n - 1);
    const targetL = topL + (bottomL - topL) * t;
    const col = chroma(entry.hex);
    const [, C, h] = col.oklch();
    if (C < 0.008 || Number.isNaN(h)) {
      return chroma.oklab(targetL, 0, 0).hex();
    }
    const targetC = C * (targetL > 0.8 ? 0.85 : 1);
    return chroma.oklch(targetL, targetC, h).hex();
  });
}

/** Mixes a scene light wash into every color in OKLab so hues feel part of one lighting setup */
export function applySceneWash(colors: string[], light: SceneLight, intensity = 0.3): string[] {
  if (light === 'original' || intensity <= 0) {
    return colors.map((c) => chroma(c).hex());
  }
  const mixAmount = clamp01(intensity) * 0.7;
  const target = SCENE_LIGHT_HEX[light];
  return colors.map((c) => chroma.mix(c, target, mixAmount, 'oklab').hex());
}

/** Picks [dominant, secondary, accent] indices: calmest color as 60%, punchiest as 10% */
export function defaultSceneRoles(colors: string[]): [number, number, number] {
  const n = colors.length;
  if (n === 0) return [0, 0, 0];
  if (n === 1) return [0, 0, 0];
  if (n === 2) return [0, 1, 1];

  const scored = colors.map((hex, i) => {
    const [L, C] = chroma(hex).oklch();
    return { i, L, C };
  });

  const dominant = scored.reduce((best, cur) => (cur.C < best.C ? cur : best), scored[0]).i;
  const withoutDom = scored.filter((s) => s.i !== dominant);
  const accent = withoutDom.reduce(
    (best, cur) => (cur.C + cur.L * 0.5 > best.C + best.L * 0.5 ? cur : best),
    withoutDom[0],
  ).i;
  const secondary = scored.find((s) => s.i !== dominant && s.i !== accent)?.i ?? accent;
  return [dominant, secondary, accent];
}
