import chroma from 'chroma-js';

import { oklabGray, oklabLightness, type ShadingTone } from './studio';

type Vec3 = [number, number, number];

/**
 * The Studio scene: a sphere of radius 1 resting on a floor at y = 0, lit by a distant disc light
 * and the sky. The path tracer builds its shader from these numbers, so the 9 tones computed here
 * and the picture on screen describe the same scene.
 */
export const SCENE = {
  /** Camera distance from the sphere, in radii, and its tilt down in radians */
  distance: 6.5,
  pitch: 0.27,
  /** Radius of the light disc: near + far * light size */
  spreadMin: 0.08,
  spreadRange: 0.42,
  lightGain: 1.05,
  skyGain: 0.75,
  /** The light pool on the floor fades from 1 to this, over this distance */
  poolFloor: 0.16,
  poolRadius: 5.2,
  /** How much of the bounced light the sphere sends back: base * tint + white */
  bounceTint: 0.6,
  bounceWhite: 0.2,
} as const;

/** Where the highlight sits on the sphere, from its center in radii: x right, y down */
export interface Highlight {
  x: number;
  y: number;
}

export const DEFAULT_HIGHLIGHT: Highlight = { x: -0.26, y: -0.32 };
/** Lowest the light goes, so it never shines from under the floor */
const MIN_LIGHT_HEIGHT = 0.15;
/** Height on the sphere, in radii, that a light above the floor can always light */
const HIGH_ENOUGH = -0.35;
/** Farther out the light is behind the sphere and leaves only a rim */
const MAX_REACH = 0.85;

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = (a: Vec3): Vec3 => {
  const length = Math.hypot(...a);
  return [a[0] / length, a[1] / length, a[2] / length];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** Two directions square to a normal */
function basis(n: Vec3): [Vec3, Vec3] {
  const t = normalize(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n));
  return [t, cross(n, t)];
}

const COS = Math.cos(SCENE.pitch);
const SIN = Math.sin(SCENE.pitch);

/** A point of the visible half of the sphere, given in radii on screen, as a world normal */
function screenNormal(x: number, y: number): Vec3 {
  const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
  return [x, -y * COS + z * SIN, y * SIN + z * COS];
}

/** Light that a viewer sees mirrored at this point of the sphere. It can be under the floor. */
function mirroredLight({ x, y }: Highlight): Vec3 {
  const n = screenNormal(x, y);
  const facing = 2 * (n[1] * SIN + n[2] * COS);
  return [facing * n[0], facing * n[1] - SIN, facing * n[2] - COS];
}

/** Closest highlight to a touch that a light above the floor can give */
export function clampHighlight(touch: Highlight): Highlight {
  const scale = Math.max(1, Math.hypot(touch.x, touch.y) / MAX_REACH);
  const x = touch.x / scale;
  const y = touch.y / scale;
  if (mirroredLight({ x, y })[1] >= MIN_LIGHT_HEIGHT) return { x, y };
  // Slides up the sphere, to where the light clears the floor
  const at = (k: number) => ({ x: x * (1 - 0.3 * k), y: y + (HIGH_ENOUGH - y) * k });
  let low = 0;
  let high = 1;
  for (let i = 0; i < 12; i++) {
    const middle = (low + high) / 2;
    if (mirroredLight(at(middle))[1] < MIN_LIGHT_HEIGHT) low = middle;
    else high = middle;
  }
  return at(high);
}

/** Direction to the light that puts the highlight at this point of the sphere */
export const lightDirection = (highlight: Highlight): Vec3 =>
  normalize(mirroredLight(clampHighlight(highlight)));

export const lightSpread = (size: number) => SCENE.spreadMin + SCENE.spreadRange * size;

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const encoded = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function linearRgb(hex: string): Vec3 {
  return chroma(hex)
    .rgb()
    .map((v) => linear(v / 255)) as Vec3;
}

const GOLDEN = 2.399963;
const LIGHT_SAMPLES = 12;
const GRID = 16;
const RAYS = 16;

/** Light that reaches each tone of the sphere after bouncing on a white floor */
export interface FloorBounce {
  light: number[];
  sky: number[];
}

/**
 * Follows light from the floor to the sphere and averages it over the part of the sphere each of
 * the 9 tones covers. The rays are fixed, so the same settings always give the same palette.
 */
export function floorBounce(highlight: Highlight, size: number, ambient: number): FloorBounce {
  const toLight = lightDirection(highlight);
  const [lt, lb] = basis(toLight);
  const spread = lightSpread(size);
  const lights = Array.from({ length: LIGHT_SAMPLES }, (_, i): Vec3 => {
    const r = spread * Math.sqrt((i + 0.5) / LIGHT_SAMPLES);
    const [a, b] = [r * Math.cos(i * GOLDEN), r * Math.sin(i * GOLDEN)];
    return normalize([0, 1, 2].map((k) => toLight[k] + lt[k] * a + lb[k] * b) as Vec3);
  });
  const sums = Array.from({ length: 9 }, () => ({ light: 0, sky: 0, count: 0 }));

  for (let i = 0; i < GRID * GRID; i++) {
    const x = (((i % GRID) + 0.5) / GRID) * 2 - 1;
    const y = ((Math.floor(i / GRID) + 0.5) / GRID) * 2 - 1;
    if (x * x + y * y >= 1) continue;
    const n = screenNormal(x, y);
    const lit = lights.reduce((sum, l) => sum + Math.max(0, dot(n, l)), 0) / LIGHT_SAMPLES;
    const bucket = sums[Math.round(toneIndex(lit, n[1], ambient))];
    const [t, b] = basis(n);
    let light = 0;
    let sky = 0;
    for (let k = 0; k < RAYS; k++) {
      const u = (k + 0.5) / RAYS;
      const r = Math.sqrt(u);
      const angle = k * GOLDEN + i;
      const [ca, sa, up] = [r * Math.cos(angle), r * Math.sin(angle), Math.sqrt(1 - u)];
      const w = [0, 1, 2].map((m) => t[m] * ca + b[m] * sa + n[m] * up) as Vec3;
      if (w[1] > -0.001) continue;
      const far = -(n[1] + 1) / w[1];
      const p: Vec3 = [n[0] + w[0] * far, -1, n[2] + w[2] * far];
      const pool =
        SCENE.poolFloor +
        (1 - SCENE.poolFloor) / (1 + (p[0] ** 2 + p[2] ** 2) / SCENE.poolRadius ** 2);
      const along = dot(p, toLight);
      const shadowed = along < 0 && along * along > dot(p, p) - 1;
      if (!shadowed) light += pool * SCENE.lightGain * toLight[1];
      sky += pool * SCENE.skyGain * ambient;
    }
    const room = (1 - 0.8 * lit) / RAYS;
    bucket.light += light * room;
    bucket.sky += sky * room;
    bucket.count++;
  }

  const out: FloorBounce = { light: [], sky: [] };
  sums.forEach(({ light, sky, count }, i) => {
    // A tone the camera cannot see takes the bounce of the one next to it
    out.light.push(count ? light / count : (out.light[i - 1] ?? 0));
    out.sky.push(count ? sky / count : (out.sky[i - 1] ?? 0));
  });
  return out;
}

/** Place on the ramp, 0 (+4) to 8 (-4), for the light a point gets and how far up it faces */
export function toneIndex(lit: number, up: number, ambient: number): number {
  const fill = ambient * (0.35 + 0.65 * (0.5 + 0.5 * up));
  return Math.min(8, Math.max(0, 8 * (0.95 - 0.92 * lit - 0.32 * fill * (1 - lit))));
}

/** Adds the floor's reflected color to the four shadow tones */
export function addFloorBounce(
  tones: ShadingTone[],
  bounce: FloorBounce,
  colors: { base: string; light: string; sky: string; floor: string },
): ShadingTone[] {
  const [base, light, sky, floor] = [colors.base, colors.light, colors.sky, colors.floor].map(
    linearRgb,
  );
  let last = Infinity;
  return tones.map((tone, i) => {
    if (tone.step >= 0) {
      last = oklabLightness(tone.hex);
      return tone;
    }
    const rgb = linearRgb(tone.hex).map((v, k) => {
      const arriving = floor[k] * (light[k] * bounce.light[i] + sky[k] * bounce.sky[i]);
      const back = arriving * (base[k] * SCENE.bounceTint + SCENE.bounceWhite);
      return 255 * encoded(Math.min(1, v + back));
    }) as Vec3;
    let color = chroma(rgb);
    // A bright floor can light the deepest shadow the most. The ramp still runs light to dark.
    const [l, a, b] = color.oklab();
    if (l > last) color = chroma.oklab(last, a, b);
    const hex = color.hex();
    last = Math.min(last, oklabLightness(hex));
    return {
      step: tone.step,
      hex,
      lightness: Math.round(oklabLightness(hex) * 100),
      grayHex: oklabGray(hex),
    };
  });
}
