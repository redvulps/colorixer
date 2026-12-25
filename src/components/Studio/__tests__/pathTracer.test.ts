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
