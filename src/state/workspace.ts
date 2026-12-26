import { create } from 'zustand';

import { DEFAULT_HIGHLIGHT, type Material, MATERIALS, NEUTRAL_LOOK } from '@/src/utils/sphereScene';
import type { SceneLight, ShadingPreset } from '@/src/utils/studio';

// Turning a tablet swaps the whole layout, so what it should not lose lives here. The stores are
// apart because the light changes with every move of a finger, and only the sphere follows it.

/** What tablets and wide windows show under the top bar. Settings opens over it. */
export type View = 'color' | 'studio' | 'palettes';

export const useView = create(() => ({ view: 'color' as View, settingsOpen: false }));

/** Goes to a view, out of Settings */
export const showView = (view: View) => useView.setState({ view, settingsOpen: false });
export const openSettings = (settingsOpen: boolean) => useView.setState({ settingsOpen });

export const NEUTRAL_FLOOR = '#7d7884';

/** Settings of the shading studio */
export const useShading = create(() => ({
  preset: 'warm' as ShadingPreset,
  customLight: null as string | null,
  ambient: 0.3,
  lightSize: 0.65,
  highlight: DEFAULT_HIGHLIGHT,
  material: MATERIALS.satin as Material,
  floor: NEUTRAL_FLOOR,
  hueShift: NEUTRAL_LOOK.hueShift as number,
  contrast: NEUTRAL_LOOK.contrast as number,
  bw: false,
  /** The light was moved by hand, so the hint about it can go */
  aimed: false,
}));

/** Settings of the scene studio */
export const useScene = create(() => ({
  light: 'sunset' as SceneLight,
  intensity: 0.3,
  roleOffset: 0,
}));

/** Back to an app that was just opened, for tests */
export function resetWorkspace() {
  useView.setState(useView.getInitialState(), true);
  useShading.setState(useShading.getInitialState(), true);
  useScene.setState(useScene.getInitialState(), true);
}
