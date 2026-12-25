import chroma from 'chroma-js';

import * as sphereScene from '../sphereScene';
import {
  clampHighlight,
  DEFAULT_HIGHLIGHT,
  lampCenter,
  lightOf,
  linearRgb,
  lookNumbers,
  type Material,
  materialName,
  MATERIALS,
  NEUTRAL_LOOK,
  SCENE,
  type SceneColors,
  sceneLights,
  shownColor,
  sphereLight,
  sphereTones,
  tonesOf,
  type Vec3,
} from '../sphereScene';
import { LIGHT_COLORS, oklabGray, oklabLightness, SHADING_PRESETS, SKY_COLORS } from '../studio';

import { CELL, jobOf, PICTURE, recorded, SCENES } from '@/scripts/reference/scenes';

const COLORS: SceneColors = {
  base: '#e05a47',
  light: '#ffe4b5',
  sky: '#b9b4e0',
  floor: '#7d7884',
  ambient: 0.3,
};
const usual = sphereLight(DEFAULT_HIGHLIGHT, 0.65, MATERIALS.satin);
const hexes = (colors: Partial<SceneColors>, look = {}) =>
  sphereTones(usual, { ...COLORS, ...colors }, { ...NEUTRAL_LOOK, ...look }).map((t) => t.hex);

describe('lamp', () => {
  const direction = (x: number, y: number) =>
    lampCenter({ x, y }).map((v) => v / SCENE.lampDistance);

  it('follows the highlight and never goes under the floor', () => {
    expect(direction(-0.4, -0.3)[0]).toBeLessThan(0);
    expect(direction(0.4, -0.3)[0]).toBeGreaterThan(0);
    for (const y of [-1, 0, 0.5, 1]) {
      const l = direction(0, y);
      expect(l[1]).toBeGreaterThan(0);
      expect(Math.hypot(...l)).toBeCloseTo(1);
    }
  });

  it('keeps the highlight where a light above the floor can put it', () => {
    const inside = clampHighlight({ x: 0.2, y: -0.1 });
    expect(inside.x).toBeCloseTo(0.2);
    expect(inside.y).toBeCloseTo(-0.1);
    const outside = clampHighlight({ x: -3, y: -4 });
    expect(outside.x / outside.y).toBeCloseTo(0.75);
    expect(Math.hypot(outside.x, outside.y)).toBeCloseTo(0.85);
  });

  it('stays in front of the sphere, low, when dragged to the bottom', () => {
    let last = direction(0, -0.2);
    for (let y = -0.2; y <= 1; y += 0.05) {
      const l = direction(0, y);
      expect(l[2]).toBeGreaterThan(0.5);
      expect(l[1]).toBeGreaterThan(0.1);
      // No jumps on the way
      expect(Math.hypot(l[0] - last[0], l[1] - last[1], l[2] - last[2])).toBeLessThan(0.25);
      last = l;
    }
    expect(direction(0.9, 0)[0]).toBeGreaterThan(0.8);
  });
});

describe('light on the sphere against Blender Cycles', () => {
  const { pixels, jobs: rendered } = recorded();
  const across = PICTURE.width / CELL;
  const down = PICTURE.height / CELL;

  it('compares with pictures of the scene as it is now', () => {
    // If this fails, run: yarn reference:render
    const jobs = Object.keys(SCENES).map((name) => jobOf(sphereScene, name));
    expect(rendered).toEqual(jobs);
    expect(pixels).toHaveLength(jobs.length * across * down * 3);
  });

  it.each(Object.keys(SCENES))('matches in %s', (name) => {
    const scene = SCENES[name];
    const lights = sceneLights(scene);
    const look = lookNumbers(scene, NEUTRAL_LOOK);
    const light = sphereLight(scene.highlight, scene.lightSize, scene.material);
    const start = Object.keys(SCENES).indexOf(name) * across * down;
    const cycles = ({ x, y }: { x: number; y: number }) => {
      const column = (PICTURE.width / 2 + x * PICTURE.radius) / CELL;
      const row = (PICTURE.height / 2 + y * PICTURE.radius) / CELL;
      const at = (start + Math.floor(row) * across + Math.floor(column)) * 3;
      return [...pixels.subarray(at, at + 3)] as Vec3;
    };

    const theirs = light.facets.map((facet) => cycles(facet.place));
    theirs.push(cycles(clampHighlight(scene.highlight)));
    const expected = tonesOf(theirs, look);
    // Few places are light on wax that the smallest lamp lights from behind, so those tones wander
    const limit = name === 'deepWax' ? 2.5 : 1.7;
    sphereTones(light, scene).forEach((tone, i) =>
      expect(chroma.deltaE(tone.hex, expected[i].hex)).toBeLessThan(limit),
    );

    const errors = light.facets
      .map((facet, i) =>
        chroma.deltaE(shownColor(lightOf(facet, lights), look), shownColor(theirs[i], look)),
      )
      .sort((a, b) => a - b);
    // A cell on the edge of a sharp reflection holds both sides of it, and a facet only one
    const sharp = scene.material.gloss > 0.6;
    const usually = scene.material.inside ? 0.8 : 0.5;
    const mean = errors.reduce((sum, e) => sum + e, 0) / errors.length;
    expect(mean).toBeLessThan(sharp ? 1.1 : usually);
    expect(errors[Math.floor(errors.length * 0.95)]).toBeLessThan(sharp ? 4 : 2 * usually);
  });
});

describe('colors too vivid for the screen', () => {
  // Cycles goes through the same display step, so the comparison above cannot see this
  it.each(['#ff0000', '#ff00ff', '#0000ff', '#e05a47'])('draw no edge on a %s sphere', (base) => {
    const look = lookNumbers({ base, light: '#ffffff', sky: '#ffffff' }, NEUTRAL_LOOK);
    // From shade to far more light than the screen can show, 2% brighter each time
    const path = Array.from({ length: 60 }, (_, i) => {
      const light = linearRgb(base).map((v) => v * 0.6 * 1.02 ** i + 0.01) as Vec3;
      return chroma(shownColor(light, look)).lab();
    });
    const bends = path
      .slice(3, -3)
      .map((lab, i) => Math.hypot(...lab.map((v, k) => path[i][k] - 2 * v + path[i + 6][k])));
    expect(Math.max(...bends)).toBeLessThan(3.5);
  });

  it('leave colors with room to spare as they are', () => {
    const look = lookNumbers({ base: '#ffffff', light: '#ffffff', sky: '#ffffff' }, NEUTRAL_LOOK);
    for (const hex of ['#7f7f7f', '#a04030', '#305080', '#800000', '#2f6f3f']) {
      expect(shownColor(linearRgb(hex), look)).toBe(hex);
    }
  });
});

describe('the 9 tones', () => {
  it('go from the highlight to the shadow, with the lit base in the middle', () => {
    const tones = sphereTones(usual, COLORS);
    expect(tones.map((tone) => tone.step)).toEqual([4, 3, 2, 1, 0, -1, -2, -3, -4]);
    for (const tone of tones) {
      expect(tone.hex).toMatch(/^#[0-9a-f]{6}$/);
      expect(tone.grayHex).toBe(oklabGray(tone.hex));
    }
    // Under a white light the middle is the color that was picked
    const plain = sphereTones(usual, { ...COLORS, light: '#ffffff', sky: '#ffffff' })[4];
    expect(plain.lightness).toBeCloseTo(100 * oklabLightness(COLORS.base), -1);
    expect(hexes({})).toEqual(hexes({}));
  });

  it('never get lighter on the way down, with every base, preset and floor', () => {
    for (const base of ['#808080', '#000000', '#ffffff', '#ff0000', '#ffd553', '#10204a']) {
      for (const preset of SHADING_PRESETS) {
        for (const floor of ['#000000', '#ffffff', '#4b86d4']) {
          const colors = { base, light: LIGHT_COLORS[preset], sky: SKY_COLORS[preset], floor };
          const values = hexes(colors).map(oklabLightness);
          values.slice(1).forEach((v, i) => expect(v).toBeLessThanOrEqual(values[i] + 0.005));
        }
      }
    }
  });

  it('change little by little while a low lamp grows into the floor', () => {
    let before: string[] | undefined;
    for (let size = 0; size <= 1; size += 0.05) {
      const light = sphereLight({ x: -0.6, y: 0.25 }, size, MATERIALS.satin);
      const tones = sphereTones(light, COLORS).map((t) => t.hex);
      tones.forEach((hex, i) => {
        if (before) expect(chroma.deltaE(hex, before[i])).toBeLessThan(1.8);
      });
      before = tones;
    }
  });

  // Few places are as light as the edge of a sharp highlight, so one more could move a tone a lot
  it.each([
    ['glossy', { metal: false, gloss: 0.88 }],
    ['the most polished metal', { metal: true, gloss: 1 }],
    ['marble', MATERIALS.marble],
  ])('change little by little on %s while the light turns', (_, material: Material) => {
    let before: string[] | undefined;
    for (let x = -0.5; x <= 0.5; x += 0.02) {
      const light = sphereLight(clampHighlight({ x, y: -0.32 }), 0.1, material);
      const tones = sphereTones(light, { ...COLORS, base: '#4b86d4' }).map((t) => t.hex);
      tones.forEach((hex, i) => {
        if (before) expect(chroma.deltaE(hex, before[i])).toBeLessThan(3);
      });
      before = tones;
    }
  });

  it('take the color of the floor in the shadows', () => {
    const blueOf = (hex: string) => parseInt(hex.slice(5), 16);
    expect(blueOf(hexes({ floor: '#4b86d4' })[7])).toBeGreaterThan(
      blueOf(hexes({ floor: '#000000' })[7]) + 10,
    );
  });

  it('take the color of the lamp in the light and of the sky in the shadows', () => {
    const blue = (hex: string) => -chroma(hex).oklab()[2];
    const [warm, cold] = [hexes({}), hexes({ light: '#829eff' })];
    expect(blue(cold[1])).toBeGreaterThan(blue(warm[1]));
    const [blueSky, redSky] = [hexes({ sky: '#4060ff' }), hexes({ sky: '#ff6040' })];
    expect(blue(blueSky[7])).toBeGreaterThan(blue(redSky[7]));
  });

  it('change with the look only when it leaves neutral', () => {
    expect(hexes({}, { hueShift: 0, contrast: 0.5 })).toEqual(hexes({}));
    expect(chroma.deltaE(hexes({}, { hueShift: 0.9 })[7], hexes({})[7])).toBeGreaterThan(4);
    const span = (list: string[]) => oklabLightness(list[0]) - oklabLightness(list[8]);
    expect(span(hexes({}, { contrast: 1 }))).toBeGreaterThan(span(hexes({})));
    expect(span(hexes({}, { contrast: 0 }))).toBeLessThan(span(hexes({})));
  });
});

describe('materials', () => {
  const tones = (material: Material, colors: Partial<SceneColors> = {}) =>
    sphereTones(sphereLight(DEFAULT_HIGHLIGHT, 0.65, material), { ...COLORS, ...colors });

  it('go by the name of the nearest paint, and metal stays metal', () => {
    for (const [name, material] of Object.entries(MATERIALS))
      expect(materialName(material)).toBe(name);
    expect(materialName({ metal: false, gloss: 0.4 })).toBe('satin');
    expect(materialName({ metal: false, gloss: 1 })).toBe('glossy');
    expect(materialName({ metal: true, gloss: 0 })).toBe('metal');
  });

  it('move the light tones of paint and spread the whole ramp of metal', () => {
    const [matte, glossy, metal] = [MATERIALS.matte, MATERIALS.glossy, MATERIALS.metal].map((m) =>
      tones(m).map((tone) => tone.lightness),
    );
    expect(glossy[0]).toBeGreaterThan(matte[0] + 5);
    expect(Math.abs(glossy[6] - matte[6])).toBeLessThan(3);
    expect(metal[0] - metal[8]).toBeGreaterThan(glossy[0] - glossy[8] + 5);
  });

  it('let light through to the shadows, more the deeper it goes', () => {
    const shadow = (depth: number) =>
      tones({ ...MATERIALS.wax, inside: { kind: 'wax', depth } }).at(-1)!;
    const [satin, shallow, deep] = [tones(MATERIALS.satin).at(-1)!, shadow(0), shadow(1)];
    // Light that barely goes in leaves the sphere as paint does
    expect(Math.abs(shallow.lightness - satin.lightness)).toBeLessThan(3);
    expect(deep.lightness).toBeGreaterThan(shallow.lightness + 5);
  });

  it('give skin redder shadows than paint, because red light goes farther', () => {
    const gray = { base: '#a0a0a0', light: '#ffffff', sky: '#ffffff', floor: '#808080' };
    const redness = (material: Material) => chroma(tones(material, gray)[7].hex).oklab()[1];
    expect(redness(MATERIALS.skin)).toBeGreaterThan(redness(MATERIALS.satin) + 0.003);
  });

  it('tint what metal mirrors, but not what the coat of paint mirrors', () => {
    const red = { base: '#c00000', light: '#ffffff', sky: '#ffffff', floor: '#808080', ambient: 1 };
    const { facets } = sphereLight(DEFAULT_HIGHLIGHT, 0.65, MATERIALS.metal);
    const [r, g] = lightOf(facets[facets.length >> 1], sceneLights(red));
    expect(g).toBeLessThan(r / 5);
    // Black paint still shows its highlight, and black metal shows next to nothing
    const black = { base: '#000000' };
    expect(tones(MATERIALS.glossy, black)[0].lightness).toBeGreaterThan(40);
  });
});
