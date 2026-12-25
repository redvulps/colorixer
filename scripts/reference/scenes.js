const fs = require('fs');
const path = require('path');

const ts = require('typescript');

const ROOT = path.join(__dirname, '../..');

/** Pictures are compared as means of square cells, which hides the noise and keeps the file small */
const CELL = 8;
const PICTURE = { width: 352, height: 288, radius: 96 };
const PIXELS = path.join(__dirname, 'cycles.f32');
const JOBS = path.join(__dirname, 'cycles.json');

const usual = {
  base: '#e05a47',
  light: '#ffe4b5',
  sky: '#b9b4e0',
  floor: '#7d7884',
  highlight: { x: -0.26, y: -0.32 },
  lightSize: 0.65,
  ambient: 0.3,
  material: { metal: false, gloss: 0.55 },
};
const white = { base: '#ffffff', light: '#ffffff', sky: '#ffffff', floor: '#ffffff' };
const inside = (kind, gloss, depth) => ({ metal: false, gloss, inside: { kind, depth } });
const night = { base: '#f2c14e', light: '#829eff', sky: '#8f8cd0', floor: '#4ca56a' };

/** Settings that push each part of the light on its own */
const SCENES = {
  usual,
  lowLargeLamp: { ...usual, highlight: { x: -0.6, y: 0.25 }, lightSize: 1 },
  smallLamp: { ...usual, highlight: { x: 0.35, y: -0.45 }, lightSize: 0 },
  lampBehind: { ...usual, highlight: { x: 0.7, y: -0.45 } },
  allWhite: { ...usual, ...white },
  blueFloor: { ...usual, floor: '#4b86d4' },
  blackFloor: { ...usual, floor: '#000000' },
  night: { ...usual, ...night },
  skyOnly: { ...usual, light: '#000000', ambient: 1 },
  vivid: { ...usual, base: '#ff0000' },
  matte: { ...usual, material: { metal: false, gloss: 0 } },
  glossy: { ...usual, material: { metal: false, gloss: 0.88 } },
  mirrorCoat: {
    ...usual,
    highlight: { x: -0.6, y: 0.25 },
    lightSize: 0.2,
    material: { metal: false, gloss: 1 },
  },
  metal: { ...usual, material: { metal: true, gloss: 0.7 } },
  mirrorMetal: {
    ...usual,
    highlight: { x: 0.35, y: -0.45 },
    lightSize: 0,
    material: { metal: true, gloss: 1 },
  },
  roughMetal: { ...usual, ...night, material: { metal: true, gloss: 0.1 } },
  skin: { ...usual, base: '#c79a85', material: inside('skin', 0.5, 0.24) },
  wax: { ...usual, material: inside('wax', 0.6, 0.8) },
  marble: { ...usual, base: '#e9e4da', material: inside('marble', 0.85, 0.5) },
  deepWax: {
    ...usual,
    ...night,
    highlight: { x: 0.7, y: -0.45 },
    lightSize: 0,
    material: inside('wax', 0.6, 1),
  },
  // In colors darker than #3d Blender keeps more light at each turn than its own formula says
  darkSkin: { ...usual, base: '#6b4a3d', floor: '#4b86d4', material: inside('skin', 0, 1) },
  thinSkin: { ...usual, base: '#c79a85', material: inside('skin', 0.5, 0) },
  whiteMarble: { ...usual, ...white, ambient: 0.3, material: inside('marble', 0.85, 1) },
};

/** The same scene in the numbers that Blender needs. `app` is the module sphereScene.ts. */
function jobOf(app, name) {
  const { SCENE } = app;
  const scene = SCENES[name];
  const { lamp, ...colors } = app.sceneLights(scene);
  const distance = SCENE.lampDistance;
  const radius = app.lampRadius(scene.lightSize);
  return {
    name,
    ...PICTURE,
    focal: PICTURE.radius * Math.sqrt(SCENE.distance ** 2 - 1),
    camera: [0, SCENE.distance * Math.sin(SCENE.pitch), SCENE.distance * Math.cos(SCENE.pitch)],
    lampCenter: app.lampCenter(scene.highlight),
    lampRadius: radius,
    lamp: lamp.map((v) => (v * (radius ** 2 + distance ** 2)) / radius ** 2),
    ...colors,
    roughness: app.roughnessOf(scene.material),
    metal: scene.material.metal,
    ior: SCENE.ior,
    steps: app.stepsOf(scene.material),
  };
}

/** What render.js kept: the cells of each scene, and the numbers they were rendered with */
const recorded = () => ({
  pixels: new Float32Array(new Uint8Array(fs.readFileSync(PIXELS)).buffer),
  jobs: JSON.parse(fs.readFileSync(JOBS, 'utf8')),
});

/** Source of an app module as CommonJS */
const compiled = (file) =>
  ts.transpileModule(fs.readFileSync(path.resolve(ROOT, file), 'utf8'), {
    compilerOptions: { module: 'CommonJS', target: 'ES2022', esModuleInterop: true },
  }).outputText;

/** The app module sphereScene.ts, and those it needs, in Node */
function sphereScene() {
  require.extensions['.ts'] = (module, file) => module._compile(compiled(file), file);
  return require('../../src/utils/sphereScene.ts');
}

module.exports = {
  CELL,
  JOBS,
  PICTURE,
  PIXELS,
  ROOT,
  SCENES,
  compiled,
  jobOf,
  recorded,
  sphereScene,
};
