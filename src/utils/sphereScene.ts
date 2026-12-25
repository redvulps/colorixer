import chroma from 'chroma-js';

import { INSIDE } from './insideTable';
import { oklabGray, type ShadingTone } from './studio';

export type Vec3 = [number, number, number];

/**
 * The Studio scene: a sphere of radius 1 centered at the origin, resting on a floor at y = -1, lit
 * by a round lamp and by an even sky. The path tracer builds its shader from these numbers, so the
 * 9 tones computed here and the picture on screen describe the same scene. `scripts/reference`
 * renders it in Blender Cycles to check both.
 */
export const SCENE = {
  /** Camera distance from the sphere, in radii, and its tilt down in radians */
  distance: 6.5,
  pitch: 0.27,
  /** Lamp distance, and its radius as a share of it: near + far * light size */
  lampDistance: 7,
  spreadMin: 0.08,
  spreadRange: 0.42,
  /** Light on the center of the sphere when it faces the lamp. At 1 paint shows its own color. */
  exposure: 1.6,
  /** How much the clear coat over the paint bends light */
  ior: 1.5,
  /** Bounces a path may take. White on white still sends light back after 8 where they touch. */
  bounces: 24,
  /** Luminance up to which the screen shows the light as it is. Above, it nears white slowly. */
  knee: 0.6,
  /** How far red light goes inside at full depth before it turns, in radii */
  deepest: 0.5,
  /** Turns that light takes inside one by one. A single jump stands for all the others. */
  turns: 2,
  /** Share of the chroma over which vivid colors ease into the brightest the screen can show */
  ease: 0.2,
} as const;

/** What the sphere is made of */
export interface Material {
  /** Metal has no paint. It tints the light it mirrors with the base color. */
  metal: boolean;
  /** 0 spreads the mirrored light all around, 1 is close to a mirror */
  gloss: number;
  /** Light goes into these and comes out somewhere else. Paint and metal stop it at the surface. */
  inside?: { kind: keyof typeof REACH; /** 0..1 */ depth: number };
}

/** How far red, green and blue light go inside, as shares of the farthest (Jensen et al. 2001) */
const REACH = {
  skin: [1, 0.37, 0.19],
  wax: [1, 0.6, 0.35],
  marble: [1, 0.65, 0.46],
} as const;

export const MATERIALS = {
  matte: { metal: false, gloss: 0 },
  satin: { metal: false, gloss: 0.55 },
  glossy: { metal: false, gloss: 0.88 },
  metal: { metal: true, gloss: 0.7 },
  skin: { metal: false, gloss: 0.5, inside: { kind: 'skin', depth: 0.24 } },
  wax: { metal: false, gloss: 0.6, inside: { kind: 'wax', depth: 0.8 } },
  marble: { metal: false, gloss: 0.85, inside: { kind: 'marble', depth: 0.5 } },
} as const satisfies Record<string, Material>;
export type MaterialName = keyof typeof MATERIALS;

/** The material that a sphere with these settings goes by */
export function materialName({ metal, gloss, inside }: Material): MaterialName {
  if (inside) return inside.kind;
  if (metal) return 'metal';
  if (gloss < 0.28) return 'matte';
  return gloss < 0.72 ? 'satin' : 'glossy';
}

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
const along = (o: Vec3, d: Vec3, t: number): Vec3 => [
  o[0] + d[0] * t,
  o[1] + d[1] * t,
  o[2] + d[2] * t,
];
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
/** x and y along the two directions of a basis, z along its normal */
const turned = ([t, b]: [Vec3, Vec3], n: Vec3, x: number, y: number, z: number): Vec3 => [
  t[0] * x + b[0] * y + n[0] * z,
  t[1] * x + b[1] * y + n[1] * z,
  t[2] * x + b[2] * y + n[2] * z,
];

const COS = Math.cos(SCENE.pitch);
const SIN = Math.sin(SCENE.pitch);
const CAMERA: Vec3 = [0, SCENE.distance * SIN, SCENE.distance * COS];
const FOCAL = Math.sqrt(SCENE.distance ** 2 - 1);

/** Point of the sphere the camera sees at a place on screen, in radii, and the way it looks there */
function seenAt({ x, y }: Highlight): { n: Vec3; d: Vec3 } {
  const d = normalize([x / FOCAL, -SIN - (y / FOCAL) * COS, -COS + (y / FOCAL) * SIN]);
  const b = dot(CAMERA, d);
  const h = Math.max(0, b * b - SCENE.distance ** 2 + 1);
  return { n: normalize(along(CAMERA, d, -b - Math.sqrt(h))), d };
}

/** Center of the lamp that a viewer sees mirrored at this point. It can be under the floor. */
function mirroredLamp(highlight: Highlight): Vec3 {
  const { n, d } = seenAt(highlight);
  const r = along(d, n, -2 * dot(d, n));
  const b = dot(n, r);
  return along(n, r, -b + Math.sqrt(b * b + SCENE.lampDistance ** 2 - 1));
}
const lampHeight = (highlight: Highlight) => mirroredLamp(highlight)[1] / SCENE.lampDistance;

/** Closest highlight to a touch that a light above the floor can give */
export function clampHighlight(touch: Highlight): Highlight {
  const scale = Math.max(1, Math.hypot(touch.x, touch.y) / MAX_REACH);
  const x = touch.x / scale;
  const y = touch.y / scale;
  if (lampHeight({ x, y }) >= MIN_LIGHT_HEIGHT) return { x, y };
  // Slides up the sphere, to where the light clears the floor
  const at = (k: number) => ({ x: x * (1 - 0.3 * k), y: y + (HIGH_ENOUGH - y) * k });
  let low = 0;
  let high = 1;
  for (let i = 0; i < 12; i++) {
    const middle = (low + high) / 2;
    if (lampHeight(at(middle)) < MIN_LIGHT_HEIGHT) low = middle;
    else high = middle;
  }
  return at(high);
}

/** Place of the lamp that puts the highlight at this point of the sphere */
export const lampCenter = (highlight: Highlight): Vec3 => mirroredLamp(clampHighlight(highlight));

export const lampRadius = (size: number) =>
  SCENE.lampDistance * (SCENE.spreadMin + SCENE.spreadRange * size);

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const encoded = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function linearRgb(hex: string): Vec3 {
  return chroma(hex)
    .rgb()
    .map((v) => linear(v / 255)) as Vec3;
}

/** Roughness as Blender counts it. A perfect mirror would leave nothing to spread. */
export const roughnessOf = ({ gloss }: Material) => Math.max(0.05, 1 - gloss);
/** Mean distance that light of each color goes inside between two turns, in radii */
export const stepsOf = ({ inside }: Material) =>
  inside &&
  (REACH[inside.kind].map((v) => v * SCENE.deepest * Math.max(0.01, inside.depth)) as Vec3);

/** What happens to red, green and blue light under the surface */
export interface Inside {
  /** Mean distance between two turns, in radii */
  steps: Vec3;
  /** Share of the light that each turn leaves */
  kept: Vec3;
  /** Radius where light that wanders outward would run out, a bit outside the sphere */
  edge: Vec3;
  /** How many times light fades by e on its way over that radius */
  fade: Vec3;
}

/**
 * Share of the light that each turn inside must leave for a flat wall to show this color:
 * color = (1 - s)(1 - 0.139s) / (1 + 1.17s), solved for s, and s * s is what a turn takes (van de
 * Hulst 1980)
 */
export function keptPerTurn(color: number): number {
  const half = 1.139 + 1.17 * color;
  return 1 - ((half - Math.sqrt(half * half - 0.556 * (1 - color))) / 0.278) ** 2;
}

/** What the path tracer needs to follow light inside, or nothing if the material keeps it out */
export function insideOf(material: Material, base: Vec3): Inside | undefined {
  const steps = stepsOf(material);
  if (!steps) return undefined;
  const kept = base.map(keptPerTurn) as Vec3;
  const edge = steps.map((step) => 1 + 0.7104 * step) as Vec3;
  const fade = kept.map((share, k) => {
    // rate / atanh(rate) = share tells how fast light fades that has lost its direction (Case and
    // Zweifel 1967)
    let low = 0;
    let high = 1;
    for (let i = 0; i < 24; i++) {
      const middle = (low + high) / 2;
      if (middle > share * Math.atanh(middle)) low = middle;
      else high = middle;
    }
    return Math.max(0.02, (low * edge[k]) / steps[k]);
  }) as Vec3;
  return { steps, kept, edge, fade };
}

const smithRoot = (alpha2: number, c: number) => Math.sqrt(alpha2 + (1 - alpha2) * c * c);
/** Share of the light a smooth facet of the coat mirrors, by the cosine of the angle to it */
export function fresnel(c: number): number {
  const g = Math.sqrt(SCENE.ior ** 2 - 1 + c * c);
  const a = (g - c) / (g + c);
  const b = (c * (g + c) - 1) / (c * (g - c) + 1);
  return 0.5 * a * a * (1 + b * b);
}

const GOLDEN = 2.399963;
/** Point i of n spread evenly over a disc */
const spiral = (i: number, n: number, turn = 0): [number, number] => {
  const r = Math.sqrt((i + 0.5) / n);
  return [r * Math.cos(i * GOLDEN + turn), r * Math.sin(i * GOLDEN + turn)];
};

/**
 * Mirrors v off a rough surface, at one of the facets it sees (Heitz 2018). x and y pick it. `m` is
 * the way the facet faces and `vh` the cosine between it and v.
 */
function offFacet([v0, v1, v2]: Vec3, alpha2: number, x: number, y0: number) {
  const alpha = Math.sqrt(alpha2);
  const s = normalize([alpha * v0, alpha * v1, v2]);
  const flat = Math.hypot(s[0], s[1]);
  const t1: Vec3 = flat > 0 ? [-s[1] / flat, s[0] / flat, 0] : [1, 0, 0];
  const half = 0.5 * (1 + s[2]);
  const y = (1 - half) * Math.sqrt(1 - x * x) + half * y0;
  const h = turned([t1, cross(s, t1)], s, x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y)));
  const m = normalize([alpha * h[0], alpha * h[1], Math.max(0, h[2])]);
  const vh = v0 * m[0] + v1 * m[1] + v2 * m[2];
  const l: Vec3 = [2 * vh * m[0] - v0, 2 * vh * m[1] - v1, 2 * vh * m[2] - v2];
  return { l, m, vh };
}
/** Share of the light sent to l that the other facets let through */
const unblocked = (alpha2: number, nv: number, nl: number) =>
  (nl * (nv + smithRoot(alpha2, nv))) / (nv * smithRoot(alpha2, nl) + nl * smithRoot(alpha2, nv));

export const MIRROR_STEPS = 16;
/** The material as the light meets it */
export interface Surface {
  metal: boolean;
  /** Square of how far the facets turn from the surface */
  alpha2: number;
  /**
   * All the light the surface mirrors, by the cosine of the view, from 0 to 1 in even steps. The
   * paint under a coat gets the rest. Metal has none, so there it is what a white metal sends back
   * with one bounce, and `amongFacets` adds the others.
   */
  mirrored: number[];
  /** The mean of it over all views */
  mean: number;
}

let lastSurface: { key: string; surface: Surface } | undefined;
export function surfaceOf(material: Material): Surface {
  const { metal } = material;
  const alpha2 = roughnessOf(material) ** 4;
  const key = `${metal} ${alpha2}`;
  if (lastSurface?.key === key) return lastSurface.surface;
  const mirrored = Array.from({ length: MIRROR_STEPS + 1 }, (_, i) => {
    const nv = Math.max(1e-3, i / MIRROR_STEPS);
    let sum = 0;
    for (let k = 0; k < 64; k++) {
      const { l, vh } = offFacet([Math.sqrt(1 - nv * nv), 0, nv], alpha2, ...spiral(k, 64));
      if (l[2] > 0) sum += (metal ? 1 : fresnel(vh)) * unblocked(alpha2, nv, l[2]);
    }
    return sum / 64;
  });
  const mean =
    mirrored.reduce((sum, share, i) => sum + share * i, 0) /
    mirrored.reduce((sum, _, i) => sum + i, 0);
  const surface = { metal, alpha2, mirrored, mean };
  lastSurface = { key, surface };
  return surface;
}
function mirroredAt({ mirrored }: Surface, nv: number) {
  const i = Math.min(MIRROR_STEPS - 1, Math.floor(nv * MIRROR_STEPS));
  return mirrored[i] + (mirrored[i + 1] - mirrored[i]) * (nv * MIRROR_STEPS - i);
}

/**
 * Light that rough metal of this color sends back after more than one facet, as a share of the
 * light a single bounce loses between them (Kulla and Conty 2017, Turquin 2019)
 */
export function amongFacets(base: number, mean: number): number {
  const tint = base + (1 - base) / 21;
  return (tint * mean) / (1 - tint * (1 - mean));
}

/** Place of a value in a rising list: the entry below it, and how far it is on the way to the next */
function between(list: readonly number[], value: number): [number, number] {
  let i = 0;
  while (i < list.length - 2 && value > list[i + 1]) i++;
  return [i, Math.min(1, Math.max(0, (value - list[i]) / (list[i + 1] - list[i])))];
}

/** Rings around a facet times the waves around each: the light that `INSIDE` counts one by one */
const NEARBY = INSIDE.angles.length * INSIDE.waves;
const COLORS = INSIDE.colors.length;
/** Points around a ring that tell its waves apart */
const AROUND = 2 * INSIDE.waves;
const POINTS = Array.from({ length: AROUND }, (_, i) => {
  const angle = (2 * Math.PI * (i + 0.5)) / AROUND;
  const waves = Array.from(
    { length: INSIDE.waves },
    (_wave, w) => ((w > 0 ? 2 : 1) * Math.cos(w * angle)) / AROUND,
  );
  return { x: Math.cos(angle), y: Math.sin(angle), waves };
});
/** Views from the side to straight ahead, by their cosine */
const VIEWS = [0.2, 0.36, 0.52, 0.68, 0.84, 1];
const FACETS = 32;

/** Where the light that leaves a facet toward a viewer went in, for a material that lets it in */
interface Ways {
  /** By view, red, green or blue, step of the base color, ring and wave */
  shares: Float64Array;
  /** All the light a white sky gets back, by red, green or blue and step of the base color */
  all: Float64Array;
  /** The same, times the cosine of the angle between the way in and the way out */
  near: Float64Array;
}

function waysInto(material: Material): Ways | undefined {
  const steps = stepsOf(material);
  if (!steps) return undefined;
  const alpha2 = roughnessOf(material) ** 4;
  const shares = new Float64Array(VIEWS.length * 3 * COLORS * NEARBY);
  const all = new Float64Array(3 * COLORS);
  const near = new Float64Array(3 * COLORS);
  const over = VIEWS.reduce((sum, nv) => sum + nv, 0);
  const size = COLORS * NEARBY;
  // First the shares for these steps, by red, green or blue, tilt, color, ring and wave
  const row = INSIDE.tilts.length * size;
  const known = steps.map((step) => {
    const [at, longer] = between(INSIDE.steps, step);
    return Float64Array.from({ length: row }, (_, n) => {
      const share = INSIDE.shares[at * row + n];
      return share + (INSIDE.shares[(at + 1) * row + n] - share) * longer;
    });
  });
  VIEWS.forEach((nv, view) => {
    for (let i = 0; i < FACETS; i++) {
      // The rough surface bends light at one of its facets, so it sets off in many directions
      const v: Vec3 = [Math.sqrt(1 - nv * nv), 0, nv];
      const { m, vh } = offFacet(v, alpha2, ...spiral(i, FACETS));
      const bent = vh / SCENE.ior - Math.sqrt(1 - (1 - vh * vh) / SCENE.ior ** 2);
      const d = along([m[0] * bent, m[1] * bent, m[2] * bent], v, -1 / SCENE.ior);
      if (d[2] >= 0) continue;
      const flat = Math.hypot(d[0], d[1]);
      const front = flat > 0 ? d[0] / flat : 1;
      const turn = Math.acos(Math.max(-1, Math.min(1, front)));
      const [tilt, further] = between(INSIDE.tilts, Math.atan2(flat, -d[2]));
      const waves = Array.from({ length: INSIDE.waves }, (_, w) => Math.cos(w * turn) / FACETS);
      known.forEach((table, k) => {
        const from = tilt * size;
        const to = (view * 3 + k) * size;
        for (let n = 0; n < size; n++) {
          const share = table[from + n] + (table[from + size + n] - table[from + n]) * further;
          shares[to + n] += share * waves[n % INSIDE.waves];
        }
      });
    }
    for (let n = 0; n < 3 * size; n += INSIDE.waves) {
      const share = (shares[view * 3 * size + n] * nv) / over;
      const color = Math.floor(n / NEARBY);
      all[color] += share;
      near[color] += share * Math.cos(INSIDE.angles[(n % NEARBY) / INSIDE.waves]);
    }
  });
  return { shares, all, near };
}

const LAMP_ROWS = 6;
const LAMP_COLUMNS = 4;
const PAINT_RAYS = 48;
/** Mirrored rays. Metal shows nothing else, so it takes as many as the paint. */
const COAT_RAYS = 12;
/** Points on the sphere, across and down */
export const GRID = 24;
/** The ones the palette comes from. The thin rim only mirrors what is behind the sphere. */
export const PLACES = Array.from({ length: GRID * GRID }, (_, i) => {
  const [column, row] = [i % GRID, Math.floor(i / GRID)];
  return { i, column, row, x: ((column + 0.5) / GRID) * 2 - 1, y: ((row + 0.5) / GRID) * 2 - 1 };
}).filter(({ x, y }) => x * x + y * y < 0.92);
/** Steps of the table of the light on the sphere, from top to bottom and around */
const TALL = 14;
const WIDE = 28;
/** Table of the light on the floor: steps away from the sphere and around it */
const RINGS = 28;
const TURNS = 18;
const FARTHEST = 40;

/** Light on a point for a white lamp and a white sky, at full strength */
interface Arriving {
  lamp: number;
  sky: number;
}

const PARTS = 7;
/** Light around a facet whose material lets it in */
interface Around {
  ways: Ways;
  nv: number;
  /** Share that the coat lets by */
  under: number;
  /**
   * For each ring and wave: lamp and sky, then the same off the floor and off sphere then floor,
   * and at the end off the floor around a sphere that glows evenly
   */
  light: Float64Array;
}

/** What one visible point of the sphere sends to the camera, before any color */
interface Facet {
  /**
   * With the base color, off the paint or mirrored by metal: straight from the lamp and sky, off a
   * white floor, off sphere then floor
   */
  paint: Arriving;
  floor: Arriving;
  again: Arriving;
  /** Mirrored without it, by the coat or by the edge of metal */
  coat: Arriving;
  coatFloor: Arriving;
  /** Light that a single bounce loses between the facets of metal, as a share of the light sent */
  lost: number;
  mean: number;
  around?: Around;
}

/** Share of a disc of radius 1 that lies below the height t */
const discBelow = (t: number) => 0.5 + (Math.asin(t) + t * Math.sqrt(1 - t * t)) / Math.PI;

interface LampPoint {
  at: Vec3;
  /** Share of the lamp it stands for */
  share: number;
}

/**
 * Points spread over the part of the lamp above the floor, each for the same area. With points on
 * all of it, the tones would jump whenever a low lamp moves one of them past the floor.
 */
function lampPoints(lamp: Vec3, radius: number): LampPoint[] {
  const sides = basis(along([0, 0, 0], lamp, 1 / SCENE.lampDistance));
  const rise = Math.max(1e-6, radius * sides[1][1]);
  const lowest = Math.max(-1, Math.min(1, (-1 - lamp[1]) / rise));
  const hidden = discBelow(lowest);
  const count = LAMP_ROWS * LAMP_COLUMNS;
  return Array.from({ length: count }, (_, i) => {
    const row = (Math.floor(i / LAMP_COLUMNS) + 0.5) / LAMP_ROWS;
    const column = ((i % LAMP_COLUMNS) + 0.5) / LAMP_COLUMNS;
    let low = lowest;
    let high = 1;
    for (let k = 0; k < 16; k++) {
      const middle = (low + high) / 2;
      if (discBelow(middle) < hidden + (1 - hidden) * row) low = middle;
      else high = middle;
    }
    const x = (2 * column - 1) * Math.sqrt(1 - low * low);
    return { at: turned(sides, lamp, x * radius, low * radius, 1), share: (1 - hidden) / count };
  });
}

/** Points of the lamp as seen from p: direction and strength */
function lampRays(p: Vec3, lamp: Vec3, points: LampPoint[], radius: number): [Vec3, number][] {
  return points.map(({ at, share }) => {
    const to: Vec3 = [at[0] - p[0], at[1] - p[1], at[2] - p[2]];
    const d2 = dot(to, to);
    const l = along([0, 0, 0], to, 1 / Math.sqrt(d2));
    const facing = Math.max(0, dot(l, lamp) / SCENE.lampDistance);
    return [l, ((facing * (SCENE.lampDistance ** 2 + radius ** 2)) / d2) * share];
  });
}

/** Light on the floor around the sphere, as a function of the place */
function floorTable(lamp: Vec3, points: LampPoint[], radius: number, bounced: number) {
  const turn = Math.atan2(lamp[2], lamp[0]);
  const table: { lamp: number; sky: number; byLamp: number; bySky: number; glow: number }[] = [];
  for (let ring = 0; ring <= RINGS; ring++) {
    const away = FARTHEST * (ring / RINGS) ** 3;
    // Share of the view of the floor that the sphere fills
    const filled = (1 + away * away) ** -1.5;
    for (let k = 0; k <= TURNS; k++) {
      const angle = turn + (Math.PI * k) / TURNS;
      const p: Vec3 = [away * Math.cos(angle), -1, away * Math.sin(angle)];
      const cell = { lamp: 0, sky: 1 - filled, byLamp: 0, bySky: 0, glow: filled * bounced };
      for (const [l, strength] of lampRays(p, lamp, points, radius)) {
        const b = dot(p, l);
        const shadowed = b < 0 && b * b > dot(p, p) - 1;
        if (!shadowed) cell.lamp += strength * Math.max(0, l[1]);
      }
      // The side of the sphere that faces this place
      const reach = Math.hypot(...p);
      const toSphere = along([0, 0, 0], p, -1 / reach);
      const sides = basis(toSphere);
      const cone = 1 / reach;
      let weight = 0;
      for (let i = 0; i < 8; i++) {
        const [x, y] = spiral(i, 8);
        const [sx, sy] = [x * cone, y * cone];
        const d = turned(sides, toSphere, sx, sy, Math.sqrt(1 - sx * sx - sy * sy));
        const b = dot(p, d);
        const n = normalize(along(p, d, -b - Math.sqrt(Math.max(0, b * b - reach ** 2 + 1))));
        const up = Math.max(0, d[1]);
        weight += up;
        cell.byLamp += (up * Math.max(0, dot(n, lamp))) / SCENE.lampDistance;
        cell.bySky += up * (0.5 + 0.5 * n[1]);
      }
      if (weight > 0) {
        cell.byLamp *= (filled * bounced) / weight;
        cell.bySky *= (filled * bounced) / weight;
      }
      table.push(cell);
    }
  }
  return (x: number, z: number) => {
    const ring = Math.min(RINGS - 1e-6, RINGS * Math.cbrt(Math.hypot(x, z) / FARTHEST));
    let angle = Math.abs(Math.atan2(z, x) - turn) % (2 * Math.PI);
    if (angle > Math.PI) angle = 2 * Math.PI - angle;
    const k = Math.min(TURNS - 1e-6, (angle / Math.PI) * TURNS);
    const [r0, k0] = [Math.floor(ring), Math.floor(k)];
    const [fr, fk] = [ring - r0, k - k0];
    const at = r0 * (TURNS + 1) + k0;
    const blend = (part: 'lamp' | 'sky' | 'byLamp' | 'bySky' | 'glow') =>
      (table[at][part] * (1 - fk) + table[at + 1][part] * fk) * (1 - fr) +
      (table[at + TURNS + 1][part] * (1 - fk) + table[at + TURNS + 2][part] * fk) * fr;
    return {
      lamp: blend('lamp'),
      sky: blend('sky'),
      byLamp: blend('byLamp'),
      bySky: blend('bySky'),
      glow: blend('glow'),
    };
  };
}

export interface SphereLight {
  facets: (Facet & { place: Highlight })[];
  /** The one under the highlight, the brightest of all */
  brightest: Facet;
}

/**
 * Follows the light to the part of the sphere the camera sees. The rays are fixed, so the same
 * settings always give the same palette, and colors come later, so changing one costs little.
 */
export function sphereLight(highlight: Highlight, size: number, material: Material): SphereLight {
  const lamp = lampCenter(highlight);
  const radius = lampRadius(size);
  const points = lampPoints(lamp, radius);
  const surface = surfaceOf(material);
  const { metal, alpha2, mean } = surface;
  const floorAt = floorTable(lamp, points, radius, metal ? 1 : 1 - mean);
  const rays = metal ? PAINT_RAYS : COAT_RAYS;
  const axis = along([0, 0, 0], lamp, 1 / SCENE.lampDistance);
  /** Brightness of the lamp itself, where 1 is the light it gives the center of the scene */
  const glow = (SCENE.lampDistance ** 2 + radius ** 2) / radius ** 2;

  const offFloor = (n: Vec3, turn: number) => {
    const sides = basis(n);
    const sum = [0, 0, 0, 0, 0];
    for (let i = 0; i < PAINT_RAYS; i++) {
      const [x, y] = spiral(i, PAINT_RAYS, turn);
      const d = turned(sides, n, x, y, Math.sqrt(1 - x * x - y * y));
      if (d[1] > -1e-3) continue;
      const far = -(n[1] + 1) / d[1];
      const there = floorAt(n[0] + d[0] * far, n[2] + d[2] * far);
      sum[0] += there.lamp / PAINT_RAYS;
      sum[1] += there.sky / PAINT_RAYS;
      sum[2] += there.byLamp / PAINT_RAYS;
      sum[3] += there.bySky / PAINT_RAYS;
      sum[4] += there.glow / PAINT_RAYS;
    }
    return sum;
  };

  /** Light that arrives all over the sphere, for materials that let it in */
  const ways = waysInto(material);
  const arriving = new Float64Array(ways ? (TALL + 1) * WIDE * PARTS : 0);
  for (let i = 0; i < arriving.length / PARTS; i++) {
    const down = (Math.PI * Math.floor(i / WIDE)) / TALL;
    const angle = (2 * Math.PI * (i % WIDE)) / WIDE;
    const flat = Math.sin(down);
    const n: Vec3 = [flat * Math.cos(angle), Math.cos(down), flat * Math.sin(angle)];
    let direct = 0;
    for (const [l, strength] of lampRays(n, lamp, points, radius)) {
      direct += strength * Math.max(0, dot(n, l));
    }
    arriving.set([direct, 0.5 + 0.5 * n[1], ...offFloor(n, i)], i * PARTS);
  }
  const aroundAt = (n: Vec3, v: Vec3, nv: number, under: number): Around | undefined => {
    if (!ways) return undefined;
    const light = new Float64Array(NEARBY * PARTS);
    const flat = Math.sqrt(1 - nv * nv);
    const front: Vec3 = flat > 1e-3 ? normalize(along(v, n, -nv)) : basis(n)[0];
    const sides: [Vec3, Vec3] = [front, cross(n, front)];
    INSIDE.angles.forEach((away, ring) => {
      const [r, up] = [Math.sin(away), Math.cos(away)];
      for (const { x, y, waves } of POINTS) {
        const q = turned(sides, n, x * r, y * r, up);
        const row = (Math.acos(Math.max(-1, Math.min(1, q[1]))) / Math.PI) * TALL;
        const column = (Math.atan2(q[2], q[0]) / (2 * Math.PI) + 1) * WIDE;
        const r0 = Math.min(TALL - 1, Math.floor(row));
        const c0 = Math.floor(column);
        const [fr, fc] = [row - r0, column - c0];
        const a = (r0 * WIDE + (c0 % WIDE)) * PARTS;
        const b = (r0 * WIDE + ((c0 + 1) % WIDE)) * PARTS;
        const below = WIDE * PARTS;
        for (let part = 0; part < PARTS; part++) {
          const here =
            (arriving[a + part] * (1 - fc) + arriving[b + part] * fc) * (1 - fr) +
            (arriving[a + below + part] * (1 - fc) + arriving[b + below + part] * fc) * fr;
          let at = ring * INSIDE.waves * PARTS + part;
          for (const wave of waves) {
            light[at] += here * wave;
            at += PARTS;
          }
        }
      }
    });
    return { ways, nv, under, light };
  };

  const facetAt = (place: Highlight, turn: number): Facet => {
    const { n, d: look } = seenAt(place);
    const v = along([0, 0, 0], look, -1);
    const nv = Math.max(1e-4, dot(n, v));
    const rv = smithRoot(alpha2, nv);
    const mirrored = mirroredAt(surface, nv);
    const under = metal || ways ? 0 : 1 - mirrored;
    const facet: Facet = {
      around: aroundAt(n, v, nv, 1 - mirrored),
      paint: { lamp: 0, sky: under * (0.5 + 0.5 * n[1]) },
      floor: { lamp: 0, sky: 0 },
      again: { lamp: 0, sky: 0 },
      coat: { lamp: 0, sky: 0 },
      coatFloor: { lamp: 0, sky: 0 },
      lost: metal ? (1 - mirrored) / mirrored : 0,
      mean,
    };
    /** Shares that a facet mirrors with the base color and without it */
    const split = (vh: number) => {
      const white = metal ? (1 - vh) ** 5 : fresnel(vh);
      return [metal ? 1 - white : 0, white];
    };
    /** How likely the facets are to mirror v this way, for all the rays, times pi */
    const byFacets = (nh2: number) =>
      ((rays * alpha2) / (1 - nh2 + alpha2 * nh2) ** 2) * (0.5 / (nv + rv));

    // Small highlights are easier to find by mirroring the view and large ones by aiming at the
    // lamp, so both ways share the work (Veach and Guibas 1995)
    for (const [l, strength] of lampRays(n, lamp, points, radius)) {
      const nl = dot(n, l);
      if (nl <= 0 || strength <= 0) continue;
      facet.paint.lamp += under * strength * nl;
      const h = normalize(along(v, l, 1));
      const found = byFacets(dot(n, h) ** 2);
      const aimed = glow / strength;
      const sent =
        (((found / rays) * nl * (nv + rv)) / (nv * smithRoot(alpha2, nl) + nl * rv)) * strength;
      const [tinted, white] = split(dot(v, h));
      facet.paint.lamp += (tinted * sent * aimed) / (aimed + found);
      facet.coat.lamp += (white * sent * aimed) / (aimed + found);
    }
    const sides = basis(n);
    if (under > 0) {
      const [byLamp, bySky, againLamp, againSky] = offFloor(n, turn).map((v) => v * under);
      facet.floor = { lamp: byLamp, sky: bySky };
      facet.again = { lamp: againLamp, sky: againSky };
    }
    const seen: Vec3 = [dot(v, sides[0]), dot(v, sides[1]), nv];
    for (let i = 0; i < rays; i++) {
      const { l, m, vh } = offFacet(seen, alpha2, ...spiral(i, rays, turn));
      if (l[2] <= 0) continue;
      const d = turned(sides, n, ...l);
      const share = unblocked(alpha2, nv, l[2]) / rays;
      const [tinted, white] = split(vh);
      const facing = dot(d, axis);
      const reach = (SCENE.lampDistance - dot(n, axis)) / facing;
      const at = along(n, d, reach);
      const off = Math.hypot(at[0] - lamp[0], at[1] - lamp[1], at[2] - lamp[2]);
      if (facing > 0 && off < radius && at[1] > -1) {
        const found = byFacets(m[2] ** 2);
        const aimed = reach ** 2 / (facing * radius ** 2 * points[0].share);
        facet.paint.lamp += (tinted * share * glow * found) / (aimed + found);
        facet.coat.lamp += (white * share * glow * found) / (aimed + found);
      }
      if (d[1] > -1e-3) {
        facet.paint.sky += tinted * share;
        facet.coat.sky += white * share;
        continue;
      }
      const far = -(n[1] + 1) / d[1];
      const there = floorAt(n[0] + d[0] * far, n[2] + d[2] * far);
      facet.floor.lamp += tinted * share * there.lamp;
      facet.floor.sky += tinted * share * there.sky;
      facet.again.lamp += tinted * share * there.byLamp;
      facet.again.sky += tinted * share * there.bySky;
      facet.coatFloor.lamp += white * share * there.lamp;
      facet.coatFloor.sky += white * share * there.sky;
    }
    return facet;
  };

  const facets = PLACES.map(({ i, x, y }) => ({ ...facetAt({ x, y }, i), place: { x, y } }));
  return { facets, brightest: facetAt(clampHighlight(highlight), 0) };
}

export interface SceneColors {
  base: string;
  light: string;
  sky: string;
  floor: string;
  /** Strength of the sky, 0..1 */
  ambient: number;
}

type Lights = Record<'base' | 'lamp' | 'sky' | 'floor', Vec3>;

/** The picked colors as linear light and as shares of light that surfaces send back */
export function sceneLights({ base, light, sky, floor, ambient }: SceneColors): Lights {
  const scaled = (hex: string, by: number) => linearRgb(hex).map((v) => v * by) as Vec3;
  return {
    base: linearRgb(base),
    lamp: scaled(light, SCENE.exposure),
    sky: scaled(sky, ambient),
    floor: linearRgb(floor),
  };
}

/** Light that comes out of a facet after it went in somewhere around it */
function fromInside({ ways, nv, under, light }: Around, { base, lamp, sky, floor }: Lights) {
  const [view, nearer] = between(VIEWS, nv);
  return base.map((color, k) => {
    const [step, more] = between(INSIDE.colors, color);
    const mix = (list: Float64Array) =>
      list[k * COLORS + step] * (1 - more) + list[k * COLORS + step + 1] * more;
    const near = mix(ways.near);
    const spread = mix(ways.all) - near;
    const tint = [lamp[k], sky[k], lamp[k] * floor[k], sky[k] * floor[k]];
    // The deeper the light goes, the more evenly the whole sphere lights the floor. Over all of the
    // sphere the lamp gives a quarter of its full light, and the sky half.
    tint.push(tint[2] * near, tint[3] * near, (tint[2] / 4 + tint[3] / 2) * spread);
    const at = ((view * 3 + k) * COLORS + step) * NEARBY;
    const next = at + 3 * COLORS * NEARBY;
    const { shares } = ways;
    let sum = 0;
    for (let n = 0, i = 0; n < NEARBY; n++) {
      const share =
        (shares[at + n] * (1 - more) + shares[at + NEARBY + n] * more) * (1 - nearer) +
        (shares[next + n] * (1 - more) + shares[next + NEARBY + n] * more) * nearer;
      let arrives = 0;
      for (let part = 0; part < PARTS; part++, i++) arrives += light[i] * tint[part];
      sum += share * arrives;
    }
    return sum * under;
  });
}

/** Linear light a facet sends to the camera */
export function lightOf(facet: Facet, lights: Lights): Vec3 {
  const { base, lamp, sky, floor } = lights;
  const inside = facet.around ? fromInside(facet.around, lights) : [0, 0, 0];
  return [0, 1, 2].map((k) => {
    const from = (part: Arriving) => lamp[k] * part.lamp + sky[k] * part.sky;
    const first =
      base[k] * (from(facet.paint) + floor[k] * (from(facet.floor) + base[k] * from(facet.again))) +
      from(facet.coat) +
      floor[k] * from(facet.coatFloor);
    return first * (1 + facet.lost * amongFacets(base[k], facet.mean)) + inside[k];
  }) as Vec3;
}

/** Changes the artist makes on top of the simulation */
export interface Look {
  /** 0 keeps the hues of the light. 1 pushes lights to the lamp's hue and shadows to the sky's. */
  hueShift: number;
  /** 0.5 keeps the contrast of the light */
  contrast: number;
  bw: boolean;
}

/** The look that shows the simulation as it is */
export const NEUTRAL_LOOK = { hueShift: 0, contrast: 0.5 } as const;

type Lab = Vec3;
const toLab = (c: Vec3): Lab => {
  const [l, m, s] = [
    0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2],
    0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2],
    0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2],
  ].map((v) => Math.cbrt(Math.max(0, v)));
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};
const fromLab = ([L, a, b]: Lab): Vec3 => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
};
/** Light above the knee nears white slowly, as film does, so bright parts keep their shape */
function toned(c: Vec3): Lab {
  const { knee } = SCENE;
  const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const scale = y > knee ? (1 - (1 - knee) * Math.exp((knee - y) / (1 - knee))) / y : 1;
  return toLab([c[0] * scale, c[1] * scale, c[2] * scale]);
}

/** Largest share of the chroma, up to `most`, that passes the test */
function share([L, a, b]: Lab, most: number, passes: (c: Vec3) => boolean): number {
  const at = (t: number) => passes(fromLab([L, a * t, b * t]));
  if (at(most)) return most;
  let low = 0;
  let high = most;
  for (let i = 0; i < 10; i++) {
    const middle = (low + high) / 2;
    if (at(middle)) low = middle;
    else high = middle;
  }
  return low;
}

/**
 * The color the screen shows, with the same lightness and hue. A vivid color gives up chroma
 * smoothly as it nears full brightness. A hard stop there would draw an edge on the sphere.
 */
function toScreen(lab: Lab): string {
  const { ease } = SCENE;
  const bright = share(lab, 1 + ease, (c) => Math.max(...c) <= 1.0005);
  const near = Math.max(0, 1 - Math.abs(1 - bright) / ease);
  const kept = Math.min(
    Math.min(1, bright) - (ease * near * near) / 4,
    share(lab, 1, (c) => Math.min(...c) >= -0.0005),
  );
  const c = fromLab([lab[0], lab[1] * Math.max(0, kept), lab[2] * Math.max(0, kept)]);
  const [r, g, blue] = c.map((v) => 255 * encoded(Math.min(1, Math.max(0, v))));
  return chroma(r, g, blue).hex();
}

const tintOf = (hex: string): [number, number] => {
  const [, a, b] = toLab(linearRgb(hex));
  const strength = Math.hypot(a, b);
  return strength < 1e-4 ? [0, 0] : [a / Math.max(0.05, strength), b / Math.max(0.05, strength)];
};

/** The look as numbers for `develop` and for the shader that does the same */
export function lookNumbers(
  { base, light, sky }: Pick<SceneColors, 'base' | 'light' | 'sky'>,
  { hueShift, contrast }: Pick<Look, 'hueShift' | 'contrast'>,
) {
  const lamp = linearRgb(light);
  return {
    /** Lightness of the base color under full light. The look turns around it. */
    middle: toned(linearRgb(base).map((v, k) => v * lamp[k]) as Vec3)[0],
    contrast: 2 ** (1.2 * (contrast - 0.5)),
    shift: 0.25 * hueShift,
    lampTint: tintOf(light),
    skyTint: tintOf(sky),
  };
}

/** From linear light to the color on screen, in OKLab, before it is fitted to the screen */
function develop(c: Vec3, look: ReturnType<typeof lookNumbers>): Lab {
  const [L, a, b] = toned(c);
  const off = L - look.middle;
  const tint = off > 0 ? look.lampTint : look.skyTint;
  const push = look.shift * Math.abs(off);
  return [
    Math.min(1, Math.max(0, look.middle + off * look.contrast)),
    a + push * tint[0],
    b + push * tint[1],
  ];
}

/** Color on screen for linear light. The shader does the same to the picture. */
export const shownColor = (c: Vec3, look: ReturnType<typeof lookNumbers>) =>
  toScreen(develop(c, look));

const STEPS = [4, 3, 2, 1, 0, -1, -2, -3, -4] as const;
/** Places on the sphere that a tone takes its color from, at least */
const ENOUGH_PLACES = 16;

/**
 * The 9 tones of the lit sphere: from its highlight to its darkest shadow, with the base color
 * under full light in the middle. Each one is the mean color of the places with that lightness.
 */
export function sphereTones(
  { facets, brightest }: SphereLight,
  colors: SceneColors,
  look: Pick<Look, 'hueShift' | 'contrast'> = NEUTRAL_LOOK,
): ShadingTone[] {
  const lights = sceneLights(colors);
  return tonesOf(
    [...facets, brightest].map((facet) => lightOf(facet, lights)),
    lookNumbers(colors, look),
  );
}

/** The 9 tones of a picture of the sphere, from the linear light of its places */
export function tonesOf(places: Vec3[], numbers: ReturnType<typeof lookNumbers>): ShadingTone[] {
  const shown = places.map((light) => develop(light, numbers)).sort((p, q) => q[0] - p[0]);
  const lightest = shown[0][0];
  // One point alone would make the tone jump while the light moves
  const deep = shown.slice(-Math.ceil(shown.length * 0.03));
  const darkest = deep.reduce((sum, tone) => sum + tone[0], 0) / deep.length;
  const range = lightest - darkest;
  // With the lamp behind the sphere little of it gets full light
  const middle = Math.min(lightest - 0.3 * range, Math.max(darkest + 0.3 * range, numbers.middle));

  return STEPS.map((step) => {
    const end = step > 0 ? lightest : darkest;
    const L = middle + ((end - middle) * Math.abs(step)) / 4;
    const weights = (width: number) =>
      shown.map((tone) => Math.exp(-(((tone[0] - L) / width) ** 2)));
    const sum = (list: number[]) => list.reduce((all, v) => all + v, 0);
    // Few places are as light as the edge of a sharp highlight. There the mean reaches farther, or
    // the tone would jump each time one more place comes near it.
    let width = Math.max(1e-3, (0.4 * Math.abs(end - middle)) / 4);
    while (sum(weights(width)) < ENOUGH_PLACES && width < 1) width *= 1.1;
    const shares = weights(width);
    const total = sum(shares);
    const a = sum(shares.map((v, i) => v * shown[i][1]));
    const b = sum(shares.map((v, i) => v * shown[i][2]));
    const hex = toScreen([L, a / total, b / total]);
    return { step, hex, lightness: Math.round(L * 100), grayHex: oklabGray(hex) };
  });
}
