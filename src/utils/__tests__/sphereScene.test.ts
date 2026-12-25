import {
  addFloorBounce,
  clampHighlight,
  DEFAULT_HIGHLIGHT,
  floorBounce,
  lightDirection,
  toneIndex,
} from '../sphereScene';
import { generateShadingRamp, oklabLightness } from '../studio';

const COLORS = { base: '#e05a47', light: '#ffe4b5', sky: '#b9b4e0' };
const tones = generateShadingRamp(COLORS.base);
const withFloor = (floor: string, highlight = DEFAULT_HIGHLIGHT) =>
  addFloorBounce(tones, floorBounce(highlight, 0.65, 0.3), { ...COLORS, floor });

describe('light direction', () => {
  it('follows the highlight and never goes under the floor', () => {
    expect(lightDirection({ x: -0.4, y: -0.3 })[0]).toBeLessThan(0);
    expect(lightDirection({ x: 0.4, y: -0.3 })[0]).toBeGreaterThan(0);
    for (const y of [-1, 0, 0.5, 1]) {
      const l = lightDirection({ x: 0, y });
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
    let last = lightDirection({ x: 0, y: -0.2 });
    for (let y = -0.2; y <= 1; y += 0.05) {
      const l = lightDirection({ x: 0, y });
      expect(l[2]).toBeGreaterThan(0.5);
      expect(l[1]).toBeGreaterThan(0.1);
      // No jumps on the way
      expect(Math.hypot(l[0] - last[0], l[1] - last[1], l[2] - last[2])).toBeLessThan(0.25);
      last = l;
    }
    expect(lightDirection({ x: 0.9, y: 0 })[0]).toBeGreaterThan(0.8);
  });
});

describe('floor bounce', () => {
  it('leaves the lit tones alone and gives the same palette every time', () => {
    const blue = withFloor('#4b86d4');
    expect(blue.slice(0, 5)).toEqual(tones.slice(0, 5));
    expect(blue).toEqual(withFloor('#4b86d4'));
  });

  it('adds nothing on a black floor and pulls the shadows to the color of a blue one', () => {
    expect(withFloor('#000000').map((tone) => tone.hex)).toEqual(tones.map((tone) => tone.hex));
    const blueOf = (hex: string) => parseInt(hex.slice(5), 16);
    expect(blueOf(withFloor('#4b86d4')[7].hex)).toBeGreaterThan(blueOf(tones[7].hex) + 10);
  });

  it.each(['#ffffff', '#ff2600', '#4b86d4', '#111111'])(
    'keeps the ramp from light to dark on %s',
    (floor) => {
      const values = withFloor(floor).map((tone) => oklabLightness(tone.hex));
      values.slice(1).forEach((value, i) => expect(value).toBeLessThanOrEqual(values[i] + 0.005));
    },
  );
});

it('places lit points at the light end of the ramp', () => {
  expect(toneIndex(1, 1, 0.3)).toBeLessThan(1);
  expect(toneIndex(0, -1, 0)).toBeGreaterThan(7);
  expect(toneIndex(0, 0, 1)).toBeLessThan(toneIndex(0, 0, 0));
});
