/**
 * Follows light inside a ball of skin, wax or marble and keeps where it comes out, for the 9 tones.
 * The path tracer follows it live, but a tablet cannot do that again for each color.
 * Run it after a change to the lists below: yarn reference:inside
 * It takes about half a minute. The walk is the same as `inside` in pathTracer.ts, to the end.
 */
const fs = require('fs');
const path = require('path');

const prettier = require('prettier');

const FILE = path.join(__dirname, '../../src/utils/insideTable.ts');
/** Mean distance between two turns, in radii of the ball */
const STEPS = [0.004, 0.03, 0.08, 0.17, 0.3, 0.5];
/** Angles between the way in and straight down */
const TILTS = [0, 0.25, 0.5, 0.75, 1, 1.2, 1.35, 1.5];
/** Color that a flat wall of the material shows */
const COLORS = [0, 0.04, 0.1, 0.2, 0.35, 0.6, 0.85, 1];
/** Angles between the way in and the way out, seen from the center */
const ANGLES = [0, 0.12, 0.27, 0.47, 0.75, 1.1, 1.55, 2.2, Math.PI];
/** Waves around each ring: even, front to back, sides, and one finer */
const WAVES = 4;
const WALKS = Number(process.env.WALKS ?? 200000);
/** In a ball this dense, what is left of the light by then comes out close by */
const LONGEST = 20000;
const UNIT = 10000;

/** Small fast random numbers from a fixed seed (Mulberry32), so each run gives the same table */
let state = 1;
function random() {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
}

/** Share of the light that each turn leaves for a color: the same as in sphereScene.ts */
function keptPerTurn(color) {
  const half = 1.139 + 1.17 * color;
  return 1 - ((half - Math.sqrt(half * half - 0.556 * (1 - color))) / 0.278) ** 2;
}

/** Shares of light from each ring around [0, 0, 1], for light that sets off to +x and down */
function follow(step, tilt) {
  const shares = COLORS.map(() => new Float64Array(ANGLES.length * WAVES));
  const kept = COLORS.map(keptPerTurn);
  for (let walk = 0; walk < WALKS; walk++) {
    let [x, y, z] = [0, 0, 1];
    let [dx, dy, dz] = [Math.sin(tilt), 0, -Math.cos(tilt)];
    let turns = 0;
    for (; turns < LONGEST; turns++) {
      const far = -Math.log(1 - random()) * step;
      const b = x * dx + y * dy + z * dz;
      const wall = Math.sqrt(Math.max(0, b * b - x * x - y * y - z * z + 1)) - b;
      const go = Math.min(far, wall);
      x += dx * go;
      y += dy * go;
      z += dz * go;
      if (far >= wall) break;
      dz = 2 * random() - 1;
      const flat = Math.sqrt(1 - dz * dz);
      const turn = 2 * Math.PI * random();
      dx = flat * Math.cos(turn);
      dy = flat * Math.sin(turn);
    }
    const flat = Math.hypot(x, y);
    const angle = Math.atan2(flat, z);
    const turned = Math.atan2(y, x);
    let ring = 0;
    while (ring < ANGLES.length - 2 && angle > ANGLES[ring + 1]) ring++;
    const part = (angle - ANGLES[ring]) / (ANGLES[ring + 1] - ANGLES[ring]);
    const waves = Array.from({ length: WAVES }, (_, w) => Math.cos(w * turned));
    shares.forEach((sums, i) => {
      const left = kept[i] ** turns / WALKS;
      waves.forEach((wave, w) => {
        sums[ring * WAVES + w] += left * wave * (1 - part);
        sums[(ring + 1) * WAVES + w] += left * wave * part;
      });
    });
  }
  return shares;
}

async function main() {
  const shares = STEPS.flatMap((step) =>
    TILTS.flatMap((tilt) => follow(step, tilt).flatMap((sums) => [...sums])),
  );
  const text = `/** Made by scripts/reference/inside.js, which explains the lists. Do not change it by hand. */
export const INSIDE = {
  steps: ${JSON.stringify(STEPS)},
  tilts: ${JSON.stringify(TILTS)},
  colors: ${JSON.stringify(COLORS)},
  angles: ${JSON.stringify(ANGLES)},
  waves: ${WAVES},
  /** By step, tilt, color, angle and wave */
  shares: ${JSON.stringify(shares.map((v) => Math.round(v * UNIT) + 0))}.map((v) => v / ${UNIT}),
};
`;
  const style = { ...(await prettier.resolveConfig(FILE)), filepath: FILE };
  fs.writeFileSync(FILE, await prettier.format(text, style));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
