import type * as sphereScene from '../../src/utils/sphereScene';

type Scene = sphereScene.SceneColors & {
  highlight: sphereScene.Highlight;
  lightSize: number;
  material: sphereScene.Material;
};

export const CELL: number;
export const PICTURE: { width: number; height: number; radius: number };
export const SCENES: Record<string, Scene>;
export function jobOf(app: typeof sphereScene, name: string): object;
export function recorded(): { pixels: Float32Array; jobs: object[] };
