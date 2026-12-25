/**
 * Draws every scene with the app's own shader in a headless Chromium and compares it with Cycles.
 * Also compares the palette, and checks that the shader and sphereScene.ts turn light into the same
 * screen colors.
 * Run it after a change to the path tracer: yarn reference:check
 * It needs a graphics card, and the headless shell that Playwright installs.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { CELL, compiled, PICTURE, PIXELS, ROOT, SCENES } = require('./scenes');

/** ΔE2000 that 95% of the cells of a scene must stay under. Around 1 an eye starts to notice. */
const LIMIT = 1;
/** The same for each tone of the palette, a mean of few places */
const TONE_LIMIT = 1.5;
/** Levels of 255 that the two versions of the display step may differ by, with the grain */
const LEVELS = 1.5;
const LOOKS = [
  { hueShift: 0, contrast: 0.5, bw: false },
  { hueShift: 0.8, contrast: 0.9, bw: false },
];

/** The small Chromium made for scripts: npx playwright install chromium-headless-shell */
function chrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const found = fs.globSync(
    '.cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell',
    {
      cwd: os.homedir(),
    },
  );
  if (found.length === 0) throw new Error('Set CHROME to a chrome-headless-shell program');
  return path.join(os.homedir(), found.sort().at(-1));
}

/** Runs in the page */
function measure({ scenes, looks, picture, cell, reference }) {
  const { PathTracer } = load('src/components/Studio/pathTracer.ts');
  const { clampHighlight, lookNumbers, PLACES, shownColor, tonesOf } = load(
    'src/utils/sphereScene.ts',
  );
  const chroma = load('chroma-js');
  const bytes = Uint8Array.from(atob(reference), (c) => c.charCodeAt(0));
  const expected = new Float32Array(bytes.buffer);
  const { width, height, radius } = picture;
  const [across, down] = [width / cell, height / cell];
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true });
  gl.endFrameEXP = () => {};
  const ball = { cx: width / 2, cy: height / 2, r: radius };

  return Object.entries(scenes).map(([name, scene], index) => {
    const numbers = lookNumbers(scene, looks[0]);
    const tracer = new PathTracer(gl, 1, 1);

    // The palette comes first, and nothing that the scene before left on the GPU may help it
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const tones = tonesOf(tracer.light(scene), numbers);
    const theirs = [...PLACES, clampHighlight(scene.highlight)].map(({ x, y }) => {
      const column = Math.floor((width / 2 + x * radius) / cell);
      const row = Math.floor((height / 2 + y * radius) / cell);
      const from = ((index * down + row) * across + column) * 3;
      return [...expected.subarray(from, from + 3)];
    });
    const wanted = tonesOf(theirs, numbers);

    while (!tracer.done) tracer.draw(scene, ball, looks[0]);
    const light = new Float32Array(width * height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, tracer.targets[0].buffer);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, light);

    const means = new Float32Array(across * down * 3);
    for (let i = 0; i < width * height; i++) {
      const row = down - 1 - Math.floor(i / width / cell);
      const at = row * across + Math.floor((i % width) / cell);
      for (let k = 0; k < 3; k++) means[at * 3 + k] += light[i * 4 + k] / cell ** 2;
    }
    const errors = [];
    for (let at = 0; at < across * down; at++) {
      const from = (index * across * down + at) * 3;
      const [ours, theirs] = [means.subarray(at * 3), expected.subarray(from)];
      const show = (c) => shownColor([c[0], c[1], c[2]], numbers);
      errors.push(chroma.deltaE(show(ours), show(theirs)));
    }
    // Past the horizon Cycles sees the sky and the app draws more floor
    const horizon = across * Math.ceil(HORIZON * down);
    const sorted = errors.slice(horizon).sort((a, b) => a - b);

    let levels = 0;
    for (const look of looks) {
      tracer.draw(scene, ball, look);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const shown = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, shown);
      const graded = lookNumbers(scene, look);
      for (let i = 0; i < width * height; i += 97) {
        // Only the sphere gets the look
        const seen = light[i * 4 + 3];
        if (seen > 0 && seen < 1) continue;
        const color = shownColor([...light.subarray(i * 4, i * 4 + 3)], seen ? graded : numbers);
        const rgb = chroma(color).rgb();
        for (let k = 0; k < 3; k++) levels = Math.max(levels, Math.abs(rgb[k] - shown[i * 4 + k]));
      }
    }
    return {
      name,
      mean: sorted.reduce((sum, e) => sum + e, 0) / sorted.length,
      p95: sorted[Math.floor(sorted.length * 0.95)],
      max: sorted.at(-1),
      tone: Math.max(...tones.map((tone, i) => chroma.deltaE(tone.hex, wanted[i].hex))),
      levels,
      error: gl.getError(),
    };
  });
}

function page() {
  const files = ['pathTracer', 'sphereScene', 'insideTable', 'studio'].map((name) =>
    name === 'pathTracer' ? `src/components/Studio/${name}.ts` : `src/utils/${name}.ts`,
  );
  const sources = Object.fromEntries(files.map((file) => [file, compiled(file)]));
  sources['chroma-js'] = fs.readFileSync(
    path.join(ROOT, 'node_modules/chroma-js/dist/chroma.min.cjs'),
    'utf8',
  );
  // The horizon is where the camera, tilted down, looks level
  const { SCENE } = evaluate(sources);
  const focal = PICTURE.radius * Math.sqrt(SCENE.distance ** 2 - 1);
  const horizon = 0.5 - (focal * Math.tan(SCENE.pitch)) / PICTURE.height;
  const input = {
    scenes: SCENES,
    looks: LOOKS,
    picture: PICTURE,
    cell: CELL,
    reference: fs.readFileSync(PIXELS).toString('base64'),
  };
  const safe = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');
  return `<!doctype html><body><script>
const HORIZON = ${Math.max(0, horizon)};
const sources = ${safe(sources)};
const loaded = {};
function load(name) {
  const file = name.startsWith('./') ? 'src/utils/' + name.slice(2) + '.ts'
    : name.startsWith('@/') ? name.slice(2) + '.ts' : name;
  if (!loaded[file]) {
    const module = { exports: {} };
    loaded[file] = module;
    new Function('module', 'exports', 'require', sources[file])(module, module.exports, load);
  }
  return loaded[file].exports;
}
let result;
try { result = (${measure})(${safe(input)}); } catch (error) { result = { failed: String(error.stack) }; }
document.body.textContent = 'RESULT' + JSON.stringify(result) + 'END';
</script></body>`;
}

function evaluate(sources) {
  const load = (name) => {
    if (!name.startsWith('./') && !name.startsWith('src/')) return require(name);
    const module = { exports: {} };
    const file = name.startsWith('./') ? `src/utils/${name.slice(2)}.ts` : name;
    new Function('module', 'exports', 'require', sources[file])(module, module.exports, load);
    return module.exports;
  };
  return load('src/utils/sphereScene.ts');
}

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'colorixer-check-'));
const file = path.join(folder, 'check.html');
fs.writeFileSync(file, page());
const flags = ['--dump-dom', '--ignore-gpu-blocklist', '--enable-gpu'];
if (process.platform === 'linux') flags.push('--use-angle=gl-egl');
const dom = execFileSync(chrome(), [...flags, `file://${file}`], {
  maxBuffer: 1 << 28,
  stdio: ['ignore', 'pipe', 'ignore'],
  timeout: 100000,
}).toString();
fs.rmSync(folder, { recursive: true, force: true });
const answer = JSON.parse(dom.match(/RESULT(.*)END/s)?.[1].replaceAll('&amp;', '&') ?? '{}');
if (!Array.isArray(answer)) {
  console.error(answer.failed ?? 'The page gave no answer');
  process.exit(1);
}
let failed = false;
for (const { name, mean, p95, max, tone, levels, error } of answer) {
  const bad = !(p95 < LIMIT) || !(tone < TONE_LIMIT) || !(levels <= LEVELS) || error !== 0;
  failed ||= bad;
  console.log(
    `${bad ? 'FAIL' : 'ok  '} ${name.padEnd(13)} ΔE mean ${mean.toFixed(2)}  p95 ${p95.toFixed(2)}`,
    ` max ${max.toFixed(2)}  tones ${tone.toFixed(2)}  display ${levels.toFixed(0)}/255${error ? `  GL error ${error}` : ''}`,
  );
}
process.exit(failed ? 1 : 0);
