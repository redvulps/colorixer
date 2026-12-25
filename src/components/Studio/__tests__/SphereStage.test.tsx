import { act, render } from '@testing-library/react-native';
import React from 'react';

import type { TracedScene } from '../pathTracer';
import { SphereStage } from '../SphereStage';

import { DEFAULT_HIGHLIGHT, MATERIALS, NEUTRAL_LOOK, PLACES } from '@/src/utils/sphereScene';

jest.mock('expo-gl', () => ({
  GLView: ({ onContextCreate }: { onContextCreate: (gl: object) => void }) => {
    const { fakeGl } = require('@/src/testing/fakeGl');
    require('react').useEffect(() => onContextCreate(fakeGl().gl), []);
    return null;
  },
}));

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

const onLight = jest.fn();
const stage = (toned: TracedScene, scene = SCENE) => (
  <SphereStage
    width={400}
    height={800}
    scene={scene}
    toned={toned}
    onLight={onLight}
    ball={{ cx: 200, cy: 400, r: 120 }}
    look={{ ...NEUTRAL_LOOK, bw: false }}
    handle
  />
);
const frames = (time = 500) => act(async () => void jest.advanceTimersByTime(time));

beforeEach(() => {
  jest.useFakeTimers();
  onLight.mockClear();
  // React Native's own stand-in for Jest gives every frame at once
  jest
    .spyOn(globalThis, 'requestAnimationFrame')
    .mockImplementation((draw) => Number(setTimeout(() => draw(performance.now()), 16)));
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('gives the light of each scene once, and again only for another scene', async () => {
  const { rerender } = await render(stage(SCENE));
  await frames();
  expect(onLight).toHaveBeenCalledTimes(1);
  expect(onLight.mock.calls[0][0].scene).toEqual(SCENE);
  expect(onLight.mock.calls[0][0].places).toHaveLength(PLACES.length + 1);

  await rerender(stage({ ...SCENE }));
  await frames();
  expect(onLight).toHaveBeenCalledTimes(1);

  const skin = { ...SCENE, material: MATERIALS.skin };
  await rerender(stage(skin));
  await frames();
  expect(onLight).toHaveBeenCalledTimes(2);
  expect(onLight.mock.calls[1][0].scene).toEqual(skin);
});
