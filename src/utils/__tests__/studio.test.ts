import chroma from 'chroma-js';

import { hueToRyb } from '../ryb';
import {
  analyzeValues,
  applySceneWash,
  balancePaletteValues,
  defaultSceneRoles,
  generateMuddyRamp,
  generateShadingRamp,
  oklabGray,
  oklabLightness,
  shadingStepLabel,
} from '../studio';

describe('generateShadingRamp', () => {
  it('returns 9 tones (+4..Base..-4) with the illuminated base at index 4', () => {
    const ramp = generateShadingRamp('#e05a47', 'warm', 0.65, 0.7);
    expect(ramp).toHaveLength(9);
    expect(ramp.map((t) => t.step)).toEqual([4, 3, 2, 1, 0, -1, -2, -3, -4]);
    expect(ramp[4].hex).not.toBe('#e05a47');
    for (const tone of ramp) {
      expect(tone.hex).toMatch(/^#[0-9a-f]{6}$/);
      expect(tone.grayHex).toMatch(/^#[0-9a-f]{6}$/);
      expect(Number.isFinite(tone.lightness)).toBe(true);
    }
    // Lightness decreases monotonically from +4 down to -4
    for (let i = 1; i < ramp.length; i++) {
      expect(ramp[i].lightness).toBeLessThan(ramp[i - 1].lightness);
    }
  });

  it('shifts warm and cool presets in different hue directions', () => {
    const warm = generateShadingRamp('#e05a47', 'warm', 0.75, 0.7);
    const cool = generateShadingRamp('#e05a47', 'cool', 0.75, 0.7);
    const baseRyb = hueToRyb(chroma('#e05a47').hsv()[0]);
    const warmLightRyb = hueToRyb(chroma(warm[1].hex).hsv()[0]);
    const coolLightRyb = hueToRyb(chroma(cool[1].hex).hsv()[0]);
    // Warm highlight pulls clockwise toward yellow (~112°); cool highlight pulls toward violet/sky
    expect(warmLightRyb).toBeGreaterThan(baseRyb);
    expect(coolLightRyb).not.toBeCloseTo(warmLightRyb, 0);
  });

  it('produces stronger hue turn at higher hueShift', () => {
    const subtle = generateShadingRamp('#3b82f6', 'warm', 0, 0.7);
    const strong = generateShadingRamp('#3b82f6', 'warm', 0.9, 0.7);
    const delta = chroma.deltaE(subtle[7].hex, strong[7].hex);
    expect(delta).toBeGreaterThan(4);
  });

  it('lights the middle tone as well as the shadows and highlights', () => {
    const ramp = (ambient: number, size: number, light: string) =>
      generateShadingRamp('#ff796d', 'warm', 0.65, 0.7, { ambient, size, light });
    const hard = ramp(0, 0, '#ffe4b5');
    const soft = ramp(0, 1, '#ffe4b5');
    const filled = ramp(1, 1, '#ffe4b5');
    const pink = ramp(1, 1, '#ff96c8');
    expect(soft[8].lightness).toBeGreaterThan(hard[8].lightness);
    expect(filled[8].lightness).toBeGreaterThan(soft[8].lightness);
    expect(pink[1].hex).not.toBe(filled[1].hex);
    expect(pink[4].hex).not.toBe(filled[4].hex);
    expect(soft[4].hex).not.toBe(hard[4].hex);
    expect(filled[4].hex).not.toBe(soft[4].hex);
  });

  it('carries blue light into bright yellow midtones and reflected shadows', () => {
    const ramp = (size: number, ambient: number, light = '#002fff') =>
      generateShadingRamp('#ffd553', 'warm', 0.65, 0.7, { light, size, ambient });
    const blue = (hex: string) => -chroma(hex).oklab()[2];
    const wide = ramp(1, 1);
    expect(blue(wide[4].hex)).toBeGreaterThan(blue('#ffd553'));
    expect(blue(wide[2].hex)).toBeGreaterThan(0);
    expect(blue(wide[2].hex)).toBeGreaterThan(blue(ramp(0, 1)[2].hex));
    expect(blue(wide[6].hex)).toBeGreaterThan(0);
    expect(blue(wide[8].hex)).toBeGreaterThan(blue(ramp(1, 0)[8].hex));
    expect(ramp(1, 0).slice(5)).toEqual(ramp(1, 0, '#ff0000').slice(5));
    for (let i = 1; i < wide.length; i++) {
      expect(wide[i].lightness).toBeLessThan(wide[i - 1].lightness);
    }
  });

  it('handles pure grey, black and white without NaN', () => {
    for (const base of ['#808080', '#000000', '#ffffff']) {
      for (const preset of ['warm', 'cool', 'overcast', 'night', 'stylized'] as const) {
        const ramp = generateShadingRamp(base, preset, 0.65, 0.7);
        expect(ramp).toHaveLength(9);
        expect(ramp[4].grayHex).toBe(oklabGray(ramp[4].hex));
        for (let i = 1; i < ramp.length; i++) {
          expect(ramp[i].lightness).toBeLessThanOrEqual(ramp[i - 1].lightness);
        }
        for (const tone of ramp) {
          expect(tone.hex).toMatch(/^#[0-9a-f]{6}$/);
          expect(Number.isNaN(tone.lightness)).toBe(false);
        }
      }
    }
  });
});

describe('generateMuddyRamp', () => {
  it('returns 9 tones keeping the exact base color at index 4', () => {
    const muddy = generateMuddyRamp('#e05a47', 0.7);
    expect(muddy).toHaveLength(9);
    expect(muddy[4]).toBe('#e05a47');
    expect(oklabLightness(muddy[0])).toBeGreaterThan(oklabLightness(muddy[4]));
    expect(oklabLightness(muddy[8])).toBeLessThan(oklabLightness(muddy[4]));
  });
});

describe('shadingStepLabel', () => {
  it('labels steps from +4 through Base down to -4', () => {
    expect([4, 3, 2, 1, 0, -1, -2, -3, -4].map(shadingStepLabel)).toEqual([
      '+4',
      '+3',
      '+2',
      '+1',
      'Base',
      '-1',
      '-2',
      '-3',
      '-4',
    ]);
  });
});

describe('analyzeValues and balancePaletteValues', () => {
  it('detects midtone collisions and fixes them when balanced', () => {
    const crowded = ['#e05a47', '#4ca66b', '#4b86d4', '#f2c14e', '#262335'];
    const before = analyzeValues(crowded);
    expect(before.status).toBe('crowded');
    expect(before.cluster?.indices.length).toBe(3);
    expect(before.points[0].colliding).toBe(true);
    expect(before.points[1].colliding).toBe(true);
    expect(before.points[2].colliding).toBe(true);
    expect(before.points[3].colliding).toBe(false);
    expect(before.points[4].colliding).toBe(false);

    const balanced = balancePaletteValues(crowded);
    expect(balanced).toHaveLength(5);
    const after = analyzeValues(balanced);
    expect(after.status).toBe('good');
    expect(after.cluster).toBeNull();
    expect(after.minGap).toBeGreaterThanOrEqual(9);
  });

  it('handles grays and single-color palettes safely', () => {
    expect(balancePaletteValues(['#808080'])).toEqual(['#808080']);
    const grayBalanced = balancePaletteValues(['#777777', '#787878', '#797979']);
    expect(analyzeValues(grayBalanced).status).toBe('good');
    expect(oklabGray('#e05a47')).toBe('#8b8b8b');
  });
});

describe('applySceneWash and defaultSceneRoles', () => {
  const base = ['#2b3a4e', '#4a6b82', '#d98a4e', '#e85d4a', '#f5d7a1'];

  it('keeps colors unchanged for original or zero intensity', () => {
    expect(applySceneWash(base, 'original', 0.5)).toEqual(base);
    expect(applySceneWash(base, 'sunset', 0)).toEqual(base);
  });

  it('shifts colors perceptually toward the chosen scene light', () => {
    const sunset = applySceneWash(base, 'sunset', 0.4);
    const night = applySceneWash(base, 'night', 0.4);
    expect(sunset).toHaveLength(5);
    expect(sunset).not.toEqual(base);
    expect(chroma.deltaE(sunset[0], '#ff8c42')).toBeLessThan(chroma.deltaE(base[0], '#ff8c42'));
    expect(chroma.deltaE(night[4], '#2a4494')).toBeLessThan(chroma.deltaE(base[4], '#2a4494'));
  });

  it('picks three distinct role indices when enough colors exist', () => {
    const [dom, sec, acc] = defaultSceneRoles(base);
    expect(new Set([dom, sec, acc]).size).toBe(3);
    expect(defaultSceneRoles(['#111111'])).toEqual([0, 0, 0]);
    expect(defaultSceneRoles(['#111111', '#ffffff'])).toEqual([0, 1, 1]);
  });
});
