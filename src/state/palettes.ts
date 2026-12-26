import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { formatShortDate, t } from '@/src/i18n';
import { useLanguage } from '@/src/state/language';
import { harmonyColors, harmonyLabel, hexToHsv, type Hsv, hsvToHex } from '@/src/utils/color';
import type { ColorHarmonyType } from '@/src/utils/colorUtils';
import { type ImageMood, moodLabel } from '@/src/utils/extract';
import { type LegacyHarmony, legacyHarmonyColors } from '@/src/utils/harmonies/legacy';
import type { StudioPalette, StudioSource, StudioTool } from '@/src/utils/studio';

export const STORAGE_KEY = 'colorixer:palettes:v1';
export const SLIDER_MODE_KEY = 'colorixer:slider-mode:v1';
const WHEEL_MODE_KEY = 'colorixer:wheel-mode:v1';

/** Channels the sliders edit: hue, saturation and value, or hue, saturation and lightness */
export type SliderMode = 'hsv' | 'hsl';
type WheelMode = 'disc' | 'triangle';

export interface SavedPalette {
  id: string;
  name: string;
  harmony: ColorHarmonyType;
  /** Base color as hex */
  base: string;
  /** Colors as saved, base first; the rules that made them may have changed since */
  colors: string[];
  /** Set when the colors came from an image, in this mood */
  mood?: ImageMood;
  /** Set when the colors came from Studio */
  studio?: StudioSource;
  /** ISO date */
  createdAt: string;
}

/** Colors taken from an image, open in the editor until the color or harmony changes */
export interface ImagePalette {
  colors: string[];
  mood: ImageMood;
  /** File name of the image */
  name: string;
}

interface State {
  hsv: Hsv;
  harmony: ColorHarmonyType;
  /** Saved palette open in the editor, until the color or harmony changes */
  currentId: string | null;
  /** Palette taken from an image, until the color or harmony changes */
  image: ImagePalette | null;
  /** Palette generated in Studio, until the color or harmony changes */
  studio: StudioPalette | null;
  /** Active tool inside the Studio tab */
  studioTool: StudioTool;
  /** Color pinned specifically for Shading via "Shade this color" shortcut */
  studioBase: string | null;
  saved: SavedPalette[];
  /** The palettes on the device were read */
  hydrated: boolean;
  /** Null until read or picked */
  sliderMode: SliderMode | null;
  wheelMode: WheelMode | null;
}

const useStore = create<State>(() => ({
  hsv: [0, 1, 1],
  harmony: 'analogous',
  currentId: null,
  image: null,
  studio: null,
  studioTool: 'shading',
  studioBase: null,
  saved: [],
  hydrated: false,
  sliderMode: null,
  wheelMode: null,
}));

/** A palette as stored by the first versions: no colors, and Square was called tetratriadic */
type StoredPalette = Omit<SavedPalette, 'colors' | 'harmony'> & {
  harmony: ColorHarmonyType | 'tetratriadic';
  colors?: string[];
};

/** Brings a stored palette up to date, keeping the colors it was saved with */
export function migratePalette(stored: StoredPalette): SavedPalette {
  if (stored.colors) return stored as SavedPalette;
  return {
    ...stored,
    harmony: stored.harmony === 'tetratriadic' ? 'square' : stored.harmony,
    colors: legacyHarmonyColors(stored.harmony as LegacyHarmony, stored.base),
  };
}

/** Next free "Palette N" name, in the current language */
function nextName(saved: SavedPalette[]): string {
  const [prefix, suffix] = t('palette.numbered', { number: '#' }).split('#');
  const used = saved
    .map((p) => p.name)
    .filter((name) => name.startsWith(prefix) && name.endsWith(suffix))
    .map((name) => Number(name.slice(prefix.length, name.length - suffix.length)))
    .filter((n) => Number.isInteger(n) && n > 0);
  return t('palette.numbered', { number: Math.max(saved.length, ...used) + 1 });
}

function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** Stores the palettes when they change, but not before they are read: that would erase them */
useStore.subscribe(({ saved, hydrated }, before) => {
  if (!hydrated || saved === before.saved) return;
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(saved)).catch((error) =>
    console.warn('Could not store saved palettes:', error),
  );
});

async function loadSaved() {
  let read: SavedPalette[] = [];
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) read = (JSON.parse(raw) as StoredPalette[]).map(migratePalette);
  } catch (error) {
    console.warn('Could not read saved palettes:', error);
  }
  useStore.setState(({ saved, hydrated }) => {
    if (hydrated) return {};
    // Keep palettes saved before storage answered
    const all = [...saved, ...read];
    return { saved: all.length > 0 ? all : saved, hydrated: true };
  });
}

async function loadMode(mode: 'sliderMode' | 'wheelMode', key: string, other: string) {
  try {
    const value = await AsyncStorage.getItem(key);
    if (value === other) useStore.setState((state) => ({ [mode]: state[mode] ?? value }));
  } catch (error) {
    console.warn('Could not read mode', key, error);
  }
}

/** Reads what the device keeps. The app calls it once, when it opens. */
export async function loadPalettes() {
  await Promise.all([
    loadSaved(),
    loadMode('sliderMode', SLIDER_MODE_KEY, 'hsl'),
    loadMode('wheelMode', WHEEL_MODE_KEY, 'triangle'),
  ]);
}

/** Back to an app that was just opened, for tests */
export const resetPalettes = () => useStore.setState(useStore.getInitialState(), true);

function pickMode(mode: Partial<State>, key: string, value: string) {
  useStore.setState(mode);
  AsyncStorage.setItem(key, value).catch((error) =>
    console.warn('Could not store mode', key, error),
  );
}

/** A color or harmony that was picked by hand leaves the palette that was open */
const CLOSED = { currentId: null, image: null, studio: null };

const actions = {
  setHsv: (hsv: Hsv) => useStore.setState({ ...CLOSED, hsv, studioBase: null }),
  setHarmony: (harmony: ColorHarmonyType) =>
    useStore.setState((state) =>
      harmony === state.harmony && !state.image && !state.studio ? state : { ...CLOSED, harmony },
    ),
  useImage: (image: ImagePalette) =>
    useStore.setState({ ...CLOSED, hsv: hexToHsv(image.colors[0]), image, studioBase: null }),
  useStudio: (studio: StudioPalette) =>
    useStore.setState({ ...CLOSED, hsv: hexToHsv(studio.base), studio }),
  setStudioTool: (studioTool: StudioTool) => useStore.setState({ studioTool }),
  setStudioBase: (studioBase: string) => useStore.setState({ studioBase }),
  shadeColor: (studioBase: string) => useStore.setState({ studioBase, studioTool: 'shading' }),
  setSliderMode: (sliderMode: SliderMode) => pickMode({ sliderMode }, SLIDER_MODE_KEY, sliderMode),
  setWheelMode: (wheelMode: WheelMode) => pickMode({ wheelMode }, WHEEL_MODE_KEY, wheelMode),
  save: (): SavedPalette => {
    const state = useStore.getState();
    const { saved, harmony, image, studio } = state;
    const palette: SavedPalette = {
      id: newId(),
      name: nextName(saved),
      harmony,
      base: hsvToHex(state.hsv),
      colors: colorsOf(state),
      ...(image && { mood: image.mood }),
      ...(studio && { studio: studio.source }),
      createdAt: new Date().toISOString(),
    };
    useStore.setState({ saved: [palette, ...saved], currentId: palette.id });
    return palette;
  },
  load: (id: string): SavedPalette | null => {
    const palette = useStore.getState().saved.find((p) => p.id === id);
    if (!palette) return null;
    const { base, harmony } = palette;
    useStore.setState({
      ...CLOSED,
      hsv: hexToHsv(base),
      harmony,
      currentId: id,
      studioBase: null,
    });
    return palette;
  },
  remove: (id: string) =>
    useStore.setState(({ saved, currentId }) => ({
      saved: saved.filter((p) => p.id !== id),
      currentId: currentId === id ? null : currentId,
    })),
};

const currentOf = ({ saved, currentId }: State) => saved.find((p) => p.id === currentId) ?? null;

let last = { harmony: '', base: '', colors: [] as string[] };

/** Colors in the editor, base first. An open saved palette shows those it was saved with. */
function colorsOf(state: State): string[] {
  const open = currentOf(state)?.colors ?? state.image?.colors ?? state.studio?.colors;
  if (open) return open;
  const { harmony } = state;
  const base = hsvToHex(state.hsv);
  // Every part of the screen asks for the same palette, so it is worked out once
  if (last.harmony !== harmony || last.base !== base) {
    last = { harmony, base, colors: harmonyColors(harmony, base) };
  }
  return last.colors;
}

/** The palette in the editor, the saved ones, and what changes them */
export function usePalette() {
  const state = useStore();
  // A new language renders every screen's texts again
  useLanguage();
  const { harmony, image, studio } = state;
  /** Saved palette open in the editor, if unchanged */
  const current = currentOf(state);
  const hasCustomSource = current ? !!(current.mood || current.studio) : !!(image || studio);

  return {
    ...state,
    ...actions,
    sliderMode: state.sliderMode ?? 'hsv',
    wheelMode: state.wheelMode ?? 'disc',
    /** Base color as hex */
    base: hsvToHex(state.hsv),
    current,
    colors: colorsOf(state),
    /** Harmony the palette follows; none when its colors came from an image */
    activeHarmony: hasCustomSource ? null : harmony,
    /** What made the palette: a harmony, or an image and its mood */
    kind: current
      ? paletteLabel(current)
      : image
        ? t('palette.fromImage', { mood: moodLabel(image.mood) })
        : studio
          ? studioLabel(studio.source)
          : harmonyLabel(harmony),
  };
}

/** Localized label describing how a Studio palette was made */
export function studioLabel(source: StudioSource): string {
  if (source.kind === 'shading') {
    return t('palette.shading', { preset: t(`studio.preset.${source.preset}`) });
  }
  if (source.kind === 'values') {
    return t('palette.values');
  }
  return t('palette.scene', { light: t(`studio.light.${source.light}`) });
}

/** What made a saved palette: its harmony, image mood or studio tool */
export function paletteLabel(palette: SavedPalette): string {
  if (palette.mood) {
    return t('palette.fromImage', { mood: moodLabel(palette.mood) });
  }
  if (palette.studio) {
    return studioLabel(palette.studio);
  }
  return harmonyLabel(palette.harmony);
}

/** Colors of a saved palette */
export function paletteColors(palette: SavedPalette): string[] {
  return palette.colors;
}

/** e.g. Nov 12 */
export function formatPaletteDate(iso: string): string {
  return formatShortDate(iso);
}
