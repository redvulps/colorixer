import type { ExpoWebGLRenderingContext } from 'expo-gl';

import { PathTracer, type TracedScene } from '../pathTracer';

import { DEFAULT_HIGHLIGHT } from '@/src/utils/sphereScene';
import { generateShadingRamp } from '@/src/utils/studio';

const SCENE: TracedScene = {
  tones: generateShadingRamp('#e05a47').map((tone) => tone.hex),
  base: '#e05a47',
  light: '#ffe4b5',
  sky: '#b9b4e0',
  floor: '#7d7884',
  highlight: DEFAULT_HIGHLIGHT,
  lightSize: 0.65,
  ambient: 0.3,
};
const BALL = { cx: 50, cy: 60, r: 30 };

/** GL context that accepts everything, with or without targets it can average frames in */
function fakeGl({ averages = true, compiles = true } = {}) {
  let half = false;
  const known: Record<string, unknown> = {
    drawingBufferWidth: 200,
    drawingBufferHeight: 300,
    HALF_FLOAT: 'half',
    FRAMEBUFFER_COMPLETE: 'complete',
    getShaderParameter: () => compiles,
    getShaderInfoLog: () => 'bad shader',
    getProgramParameter: () => true,
    texImage2D: jest.fn((...args: unknown[]) => (half = args.includes('half'))),
    checkFramebufferStatus: () => (half && !averages ? 'unsupported' : 'complete'),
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
    tracer.draw(SCENE, BALL, false);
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
  tracer.draw(SCENE, BALL, true);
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
  tracer.draw(SCENE, BALL, false);
  expect(known.uniform1i).toHaveBeenCalledWith('uFrame', 0);
});

it('traces everything in one frame where the GPU has no float targets', () => {
  const { gl } = fakeGl({ averages: false });
  expect(finish(new PathTracer(gl, 2, 1.5))).toBe(1);
});

it('reports a shader the GPU rejects', () => {
  expect(() => new PathTracer(fakeGl({ compiles: false }).gl, 2, 1.5)).toThrow('bad shader');
});
