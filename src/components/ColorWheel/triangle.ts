import type { Hsv } from '@/src/utils/color';

// Fractions of the picker diameter, matching scripts/generate-color-wheel.js.
export const RADIUS = 0.376;
export const HEIGHT = Math.sqrt(3) * RADIUS;
export const INNER = 0.415;

export function marker([, s, v]: Hsv) {
  return { x: RADIUS * (1.5 * s * v - 0.5), y: (HEIGHT * (1 - v - v * (1 - s))) / 2 };
}

// Project onto the nearest edge of the equilateral triangle when dragging outside.
export function triangleColor(x: number, y: number, [h, s]: Hsv): Hsv {
  const hue = (x / RADIUS + 0.5) / 1.5;
  const white = (1 - hue) / 2 - y / HEIGHT;
  const black = 1 - hue - white;
  const shift = Math.min(hue, white, black, 0) / 2;
  const pure = Math.min(1, Math.max(0, hue + shift));
  const value = Math.min(1, pure + Math.max(0, white + shift));
  return [h, value > 1e-8 ? pure / value : s, value];
}
