import type { ExpoWebGLRenderingContext } from 'expo-gl';

/** GL context that accepts everything, with or without targets it can average frames in */
export function fakeGl({ targets = ['float', 'half'], compiles = true } = {}) {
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
