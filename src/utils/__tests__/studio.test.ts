import chroma from 'chroma-js';

import {
  analyzeValues,
  applySceneWash,
  balancePaletteValues,
  defaultSceneRoles,
  generateMuddyRamp,
  oklabGray,
  oklabLightness,
  shadingStepLabel,
} from '../studio';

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
