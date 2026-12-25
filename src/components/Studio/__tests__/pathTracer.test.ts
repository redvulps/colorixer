import type { ExpoWebGLRenderingContext } from 'expo-gl';

import { PathTracer, type TracedScene } from '../pathTracer';

import { DEFAULT_HIGHLIGHT, MATERIALS, NEUTRAL_LOOK } from '@/src/utils/sphereScene';

const SCENE: TracedScene = {
  base: '#e05a47',
  light: '#ffe4b5',
  sky: '#b9b4e0',
  floor: '#7d7884',
  highlight: DEFAULT_HIGHLIGHT,
  lightSize: 0.65,
  ambient: 0.3,
  material: MATERIALS.satin,
};
const BALL = { cx: 50, cy: 60, r: 30 };
const LOOK = { ...NEUTRAL_LOOK, bw: false };

/** GL context that accepts everything, with or without targets it can average frames in */
function fakeGl({ targets = ['float', 'half'], compiles = true } = {}) {
  let kind = 'packed';
  const known: Record<string, unknown> = {
    drawingBufferWidth: 200,
    drawingBufferHeight: 300,
    FLOAT: 'float',
    HALF_FLOAT: 'half',
    FRAMEBUFFER_COMPLETE: 'complete',
    getShaderParameter: () => compiles,
    getShaderInfoLog: () => 'bad shader',
    getProgramParameter: () => true,
    texImage2D: jest.fn((...args: unknown[]) => {
      kind = ['float', 'half'].find((type) => args.includes(type)) ?? 'packed';
    }),
    checkFramebufferStatus: () =>
      [...targets, 'packed'].includes(kind) ? 'complete' : 'unsupported',
    drawArrays: jest.fn(),
    uniform1i: jest.fn(),
    getUniformLocation: (_: unknown, name: string) => name,
  };
  const gl = new Proxy(known, {
    get: (target, name: string) => {
      if (!(name in target)) target[name] = /^[A-Z_\d]+$/.test(name) ? name : jest.fn(() => ({}));
      return target[name];
    },
  });
  return { gl: gl as unknown as ExpoWebGLRenderingContext, known };
}

/** Draws until the tracer rests, and returns the frames it took */
function finish(tracer: PathTracer) {
  let frames = 0;
  while (!tracer.done && frames < 2000) {
    tracer.draw(SCENE, BALL, LOOK);
    frames++;
  }
  return frames;
}

it('averages frames until the picture is clean, then only redraws it', () => {
  const { gl, known } = fakeGl();
  const tracer = new PathTracer(gl, 2, 1.5);
  expect(finish(tracer)).toBeGreaterThan(10);
  expect(tracer.done).toBe(true);

  const draws = jest.mocked(known.drawArrays as jest.Mock);
  draws.mockClear();
  tracer.draw(SCENE, BALL, { ...LOOK, bw: true });
  expect(draws).toHaveBeenCalledTimes(1);
  expect(known.uniform1i).toHaveBeenCalledWith('uGray', 1);
});

it('starts over when the scene changes', () => {
  const { gl, known } = fakeGl();
  const tracer = new PathTracer(gl, 2, 1.5);
  finish(tracer);
  tracer.restart();
  expect(tracer.done).toBe(false);
  jest.mocked(known.uniform1i as jest.Mock).mockClear();
  tracer.draw(SCENE, BALL, LOOK);
  expect(known.uniform1i).toHaveBeenCalledWith('uFrame', 0);
});

it('counts the light that skin gives back once for each color', () => {
  const { gl, known } = fakeGl();
  const tracer = new PathTracer(gl, 2, 1.5);
  const draws = jest.mocked(known.drawArrays as jest.Mock);
  const drawsFor = (scene: TracedScene) => {
    draws.mockClear();
    tracer.draw(scene, BALL, LOOK);
    return draws.mock.calls.length;
  };
  const skin = { ...SCENE, material: MATERIALS.skin };
  expect(drawsFor(skin)).toBe(3);
  expect(drawsFor(skin)).toBe(2);
  expect(drawsFor({ ...skin, base: '#c79a85' })).toBe(3);
  expect(drawsFor(SCENE)).toBe(2);
});

describe('on a GPU that works behind the app', () => {
  /** Ticks at 90 Hz over a GPU that takes `cost` ms a path and 5 ms to show a frame */
  function slowGl(cost: number) {
    const { gl, known } = fakeGl();
    const gpu = { cost, paths: 0, free: 0, now: 0 };
    jest.spyOn(performance, 'now').mockImplementation(() => gpu.now);
    known.uniform1i = jest.fn((name: string, value: number) => {
      if (name === 'uSamples') gpu.paths = value;
    });
    known.drawArrays = jest.fn(() => {
      gpu.free = Math.max(gpu.free, gpu.now) + (gpu.paths ? gpu.paths * gpu.cost : 5);
      gpu.paths = 0;
    });
    known.readPixels = jest.fn(() => {
      gpu.now = Math.max(gpu.now, gpu.free) + 0.5;
    });
    const tracer = new PathTracer(gl, 2, 1.5);
    /** Draws up to `frames` frames, and returns the time from each one to the next */
    const run = (scene: TracedScene, frames = Infinity) => {
      const times = [];
      while (!tracer.done && times.length < frames) {
        const started = gpu.now;
        tracer.draw(scene, BALL, LOOK);
        gpu.now = Math.ceil((gpu.now + 2) / 11) * 11;
        times.push(gpu.now - started);
      }
      return times;
    };
    return { tracer, gpu, known, run };
  }
  const sum = (times: number[]) => times.reduce((a, b) => a + b, 0);
  const skin = { ...SCENE, material: MATERIALS.skin };
  afterEach(() => jest.restoreAllMocks());

  it('keeps the GPU busy without a queue of frames', () => {
    const { tracer, gpu, run } = slowGl(8);
    run(SCENE);
    tracer.restart();
    const times = run(skin);
    // 512 paths, each 8 ms, and 5 ms for each frame shown
    expect(sum(times)).toBeLessThan(1.15 * (512 * 8 + times.length * 5));
    expect(sum(times)).toBeLessThan(6600);
    expect(Math.max(...times)).toBeLessThanOrEqual(55);
    expect(gpu.free - gpu.now).toBeLessThan(66);
  });

  it('stays fluid while the light moves', () => {
    const { tracer, run } = slowGl(8);
    run(SCENE);
    const times = Array.from({ length: 60 }, () => {
      tracer.restart();
      return run(skin, 1)[0];
    });
    expect(sum(times) / times.length).toBeLessThan(24);
  });

  it('finds how much a fast GPU takes, and gives less to a material that costs more', () => {
    const { tracer, gpu, run } = slowGl(0.3);
    expect(run(SCENE).length).toBeLessThan(50);
    gpu.cost = 3;
    tracer.restart();
    const times = run(skin);
    expect(Math.max(...times)).toBeLessThanOrEqual(66);
    expect(sum(times)).toBeLessThan(1.6 * 512 * 3);
  });

  it('chooses how many pixels to trace only when it opens', () => {
    const { tracer, gpu, known, run } = slowGl(8);
    run(SCENE);
    jest.mocked(known.texImage2D as jest.Mock).mockClear();
    gpu.cost = 60;
    tracer.restart();
    run(SCENE);
    expect(known.texImage2D).not.toHaveBeenCalled();
  });
});

it('traces everything in one frame where the GPU has no float targets', () => {
  const { gl } = fakeGl({ targets: [] });
  expect(finish(new PathTracer(gl, 2, 1.5))).toBe(1);
});

it('still averages frames where the GPU only has half floats', () => {
  const { gl } = fakeGl({ targets: ['half'] });
  expect(finish(new PathTracer(gl, 2, 1.5))).toBeGreaterThan(10);
});

it('reports a shader the GPU rejects', () => {
  expect(() => new PathTracer(fakeGl({ compiles: false }).gl, 2, 1.5)).toThrow('bad shader');
});
