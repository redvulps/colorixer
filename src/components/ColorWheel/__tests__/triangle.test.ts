import { HEIGHT, marker, RADIUS, triangleColor } from '../triangle';

it('round trips the selected hue, white and black mixture', () => {
  for (const s of [0, 0.2, 0.8, 1])
    for (const v of [0, 0.1, 0.4, 1]) {
      const { x, y } = marker([25, s, v]);
      const result = triangleColor(x, y, [25, s, v]);
      expect(result[0]).toBe(25);
      expect(result[1]).toBeCloseTo(s);
      expect(result[2]).toBeCloseTo(v);
    }
});
it('clamps drags at the grey edge and vertices', () => {
  expect(triangleColor(-1, 0, [30, 1, 1])).toEqual([30, 0, 0.5]);
  expect(triangleColor(1, 0, [30, 0, 0])).toEqual([30, 1, 1]);
  expect(triangleColor(-RADIUS, HEIGHT, [30, 0.7, 1])).toEqual([30, 0.7, 0]);
  expect(triangleColor(-RADIUS, -HEIGHT, [30, 1, 1])).toEqual([30, 0, 1]);
});
