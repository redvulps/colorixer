import { type Box, stageLayout } from '../studioLayout';

const NONE = { top: 0, bottom: 0, left: 0, right: 0 };
const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

it('matches the design on a 411 × 914 phone', () => {
  const layout = stageLayout({
    width: 411,
    height: 823,
    insets: { ...NONE, top: 34 },
    rampHeight: 66,
    popover: 256,
  });
  expect(layout.side).toBe(false);
  expect(layout.switcher).toEqual({ x: 16, y: 42, width: 267, height: 44 });
  expect(layout.ramp).toEqual({ x: 16, y: 96, width: 379, height: 66 });
  expect(layout.dock).toEqual({ x: 16, y: 747, width: 379, height: 64 });
  expect(layout.popover.bottom).toBe(735);
});

// Phones, a phone held sideways, a small window, tablets and a desktop, without the bars around
const SIZES = [
  [360, 540],
  [411, 836],
  [914, 333],
  [700, 520],
  [1024, 540],
  [800, 1196],
  [1280, 740],
  [1920, 1020],
];

it.each(SIZES)('keeps the controls apart and the sphere in view at %i × %i', (width, height) => {
  for (const popover of [null, 256]) {
    for (const rampHeight of [66, 102]) {
      const layout = stageLayout({ width, height, insets: NONE, rampHeight, popover });
      const { switcher, ramp, dock, ball, progress } = layout;
      const sphere = {
        x: ball.cx - ball.r,
        y: ball.cy - ball.r,
        width: 2 * ball.r,
        height: 2 * ball.r,
      };
      expect(overlap(switcher, ramp)).toBe(false);
      expect(overlap(switcher, dock)).toBe(false);
      expect(overlap(ramp, dock)).toBe(false);
      expect(dock.y + dock.height).toBeLessThanOrEqual(height);
      expect(ball.cx - ball.r).toBeGreaterThanOrEqual(0);
      expect(ball.cx + ball.r).toBeLessThanOrEqual(width);
      expect(ball.cy + ball.r).toBeLessThanOrEqual(height);
      for (const other of [switcher, ramp, dock, sphere]) {
        expect(overlap(progress, other)).toBe(false);
      }
      expect(progress.x + progress.width).toBeLessThanOrEqual(width);
      expect(progress.y + progress.height).toBeLessThanOrEqual(height);
      if (popover === null) continue;
      const shown = Math.min(popover, layout.popover.maxHeight);
      const card = { ...layout.popover, y: layout.popover.bottom - shown, height: shown };
      expect(shown).toBeGreaterThan(100);
      expect(overlap(card, dock)).toBe(false);
      // A ramp in the header row stays readable; one in its own row may be covered
      if (ramp.y === switcher.y) expect(overlap(card, ramp)).toBe(false);
      expect(card.x + card.width).toBeLessThanOrEqual(width);
      expect(overlap(card, sphere)).toBe(false);
      expect(overlap(card, progress)).toBe(false);
    }
  }
});

it.each(SIZES)('keeps an open popover above the keyboard at %i × %i', (width, height) => {
  const keyboardTop = height * 0.6;
  const { popover } = stageLayout({
    width,
    height,
    insets: NONE,
    rampHeight: 66,
    popover: 256,
    keyboardTop,
  });
  expect(popover.bottom).toBeLessThanOrEqual(keyboardTop);
  expect(popover.maxHeight).toBeGreaterThan(60);
});
