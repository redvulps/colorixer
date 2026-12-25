/**
 * Renders the scenes in Blender Cycles and keeps the cell means that the tests compare with. Scenes
 * whose numbers are the same as in the last run keep their picture.
 * Run it after a change to SCENE in sphereScene.ts or to scenes.js: yarn reference:render
 * After a change to cycles.py render every scene: ALL=1 yarn reference:render
 * It needs Blender 5, takes a few minutes, and uses most of the processor.
 */
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');

const prettier = require('prettier');

const { CELL, compiled, JOBS, jobOf, PICTURE, PIXELS, recorded, SCENES } = require('./scenes');

const SAMPLES = Number(process.env.SAMPLES ?? 512);
const AT_ONCE = 3;

const load = (file) => {
  const module = { exports: {} };
  const find = (name) =>
    name.startsWith('./') ? load(`src/utils/${name.slice(2)}.ts`) : require(name);
  new Function('module', 'exports', 'require', compiled(file))(module, module.exports, find);
  return module.exports;
};

function cells(file) {
  const picture = new Float32Array(new Uint8Array(fs.readFileSync(file)).buffer);
  const { width, height } = PICTURE;
  const means = new Float32Array((width / CELL) * (height / CELL) * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cell = Math.floor(y / CELL) * (width / CELL) + Math.floor(x / CELL);
      for (let k = 0; k < 3; k++) {
        means[cell * 3 + k] += picture[(y * width + x) * 3 + k] / CELL ** 2;
      }
    }
  }
  return means;
}

async function main() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'colorixer-reference-'));
  const jobs = Object.keys(SCENES).map((name) => jobOf(load('src/utils/sphereScene.ts'), name));
  const kept = new Map();
  if (!process.env.ALL && fs.existsSync(JOBS)) {
    const { pixels, jobs: before } = recorded();
    const size = pixels.length / before.length;
    before.forEach((job, i) =>
      kept.set(JSON.stringify(job), pixels.slice(i * size, (i + 1) * size)),
    );
  }
  const changed = jobs.filter((job) => !kept.has(JSON.stringify(job)));
  const out = ({ name }) => path.join(folder, `${name}.f32`);
  const threads = Math.max(1, Math.floor((os.cpus().length - 3) / AT_ONCE));
  await Promise.all(
    Array.from({ length: AT_ONCE }, (_, i) => {
      const part = path.join(folder, `jobs${i}.json`);
      const mine = changed.filter((_job, k) => k % AT_ONCE === i);
      fs.writeFileSync(
        part,
        JSON.stringify(mine.map((job) => ({ ...job, samples: SAMPLES, out: out(job) }))),
      );
      const script = path.join(__dirname, 'cycles.py');
      return promisify(execFile)(
        process.env.BLENDER ?? 'blender',
        ['-b', '--factory-startup', '--python-exit-code', '1', '-P', script, '--', part, threads],
        { maxBuffer: 1 << 28 },
      );
    }),
  );
  const pictures = jobs.map((job) => kept.get(JSON.stringify(job)) ?? cells(out(job)));
  fs.writeFileSync(PIXELS, Buffer.concat(pictures.map((means) => Buffer.from(means.buffer))));
  const style = { ...(await prettier.resolveConfig(JOBS)), filepath: JOBS };
  fs.writeFileSync(JOBS, await prettier.format(JSON.stringify(jobs, null, 2), style));
  fs.rmSync(folder, { recursive: true });
  console.log(`${changed.length} of ${jobs.length} scenes rendered in ${PIXELS}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
