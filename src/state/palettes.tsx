import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';

import { formatShortDate, type Locale, t } from '@/src/i18n';
import { useLanguage } from '@/src/state/language';
import { harmonyColors, harmonyLabel, hexToHsv, type Hsv, hsvToHex } from '@/src/utils/color';
import type { ColorHarmonyType } from '@/src/utils/colorUtils';
import { type ImageMood, moodLabel } from '@/src/utils/extract';
import { type LegacyHarmony, legacyHarmonyColors } from '@/src/utils/harmonies/legacy';
import type { StudioPalette, StudioSource, StudioTool } from '@/src/utils/studio';

export const STORAGE_KEY = 'colorixer:palettes:v1';
export const SLIDER_MODE_KEY = 'colorixer:slider-mode:v1';

/** Channels the sliders edit: hue, saturation and value, or hue, saturation and lightness */
export type SliderMode = 'hsv' | 'hsl';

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
  hydrated: boolean;
}

type Action =
  | { type: 'setHsv'; hsv: Hsv }
  | { type: 'setHarmony'; harmony: ColorHarmonyType }
  | { type: 'useImage'; image: ImagePalette }
  | { type: 'useStudio'; palette: StudioPalette }
  | { type: 'setStudioTool'; tool: StudioTool }
  | { type: 'setStudioBase'; color: string }
  | { type: 'shadeColor'; color: string }
  | { type: 'save'; palette: SavedPalette }
  | { type: 'load'; id: string }
  | { type: 'remove'; id: string }
  | { type: 'hydrate'; saved: SavedPalette[] };

const initialState: State = {
  hsv: [0, 1, 1],
  harmony: 'analogous',
  currentId: null,
  image: null,
  studio: null,
  studioTool: 'shading',
  studioBase: null,
  saved: [],
  hydrated: false,
};

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'setHsv':
      return {
        ...state,
        hsv: action.hsv,
        currentId: null,
        image: null,
        studio: null,
        studioBase: null,
      };
    case 'setHarmony':
      return action.harmony === state.harmony && !state.image && !state.studio
        ? state
        : { ...state, harmony: action.harmony, currentId: null, image: null, studio: null };
    case 'useImage':
      return {
        ...state,
        hsv: hexToHsv(action.image.colors[0]),
        image: action.image,
        studio: null,
        studioBase: null,
        currentId: null,
      };
    case 'useStudio':
      return {
        ...state,
        hsv: hexToHsv(action.palette.base),
        studio: action.palette,
        image: null,
        currentId: null,
      };
    case 'setStudioTool':
      return { ...state, studioTool: action.tool };
    case 'setStudioBase':
      return { ...state, studioBase: action.color };
    case 'shadeColor':
      return { ...state, studioBase: action.color, studioTool: 'shading' };
    case 'save':
      return { ...state, saved: [action.palette, ...state.saved], currentId: action.palette.id };
    case 'load': {
      const palette = state.saved.find((p) => p.id === action.id);
      if (!palette) return state;
      return {
        ...state,
        hsv: hexToHsv(palette.base),
        harmony: palette.harmony,
        currentId: palette.id,
        image: null,
        studio: null,
        studioBase: null,
      };
    }
    case 'remove':
      return {
        ...state,
        saved: state.saved.filter((p) => p.id !== action.id),
        currentId: state.currentId === action.id ? null : state.currentId,
      };
    case 'hydrate':
      // Keep palettes saved before storage answered
      return { ...state, saved: [...state.saved, ...action.saved], hydrated: true };
  }
}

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

interface PaletteContextValue {
  hsv: Hsv;
  harmony: ColorHarmonyType;
  /** Harmony the palette follows; none when its colors came from an image */
  activeHarmony: ColorHarmonyType | null;
  /** What made the palette: a harmony, or an image and its mood */
  kind: string;
  /** Palette taken from an image, while it is open */
  image: ImagePalette | null;
  /** Palette generated in Studio, while it is open */
  studio: StudioPalette | null;
  /** Active tool inside Studio */
  studioTool: StudioTool;
  /** Optional color pinned specifically for Shading */
  studioBase: string | null;
  wheelMode: WheelMode;
  setWheelMode: (mode: WheelMode) => void;
  sliderMode: SliderMode;
  /** Base color as hex */
  base: string;
  /** Harmony colors, base first */
  colors: string[];
  /** Saved palette open in the editor, if unchanged */
  current: SavedPalette | null;
  saved: SavedPalette[];
  setHsv: (hsv: Hsv) => void;
  setHarmony: (harmony: ColorHarmonyType) => void;
  setSliderMode: (mode: SliderMode) => void;
  useImage: (image: ImagePalette) => void;
  useStudio: (palette: StudioPalette) => void;
  setStudioTool: (tool: StudioTool) => void;
  setStudioBase: (color: string) => void;
  shadeColor: (color: string) => void;
  save: () => SavedPalette;
  load: (id: string) => SavedPalette | null;
  remove: (id: string) => void;
  /** Language in use, so screens render again when it changes */
  locale: Locale;
}

const PaletteContext = createContext<PaletteContextValue | null>(null);

type WheelMode = 'disc' | 'triangle';

function useStoredMode<T extends string>(key: string, initial: T, alternate: T) {
  const [mode, setMode] = useState(initial);
  const picked = useRef(false);
  useEffect(() => {
    AsyncStorage.getItem(key)
      .then((value) => {
        if (!picked.current && value === alternate) setMode(alternate);
      })
      .catch((error) => console.warn('Could not read mode', key, error));
  }, [key, alternate]);
  const pick = useCallback(
    (value: T) => {
      picked.current = true;
      setMode(value);
      AsyncStorage.setItem(key, value).catch((error) =>
        console.warn('Could not store mode', key, error),
      );
    },
    [key],
  );
  return [mode, pick] as const;
}

export function PaletteProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  // A new language gives a new value, so every screen renders its texts again
  const { locale } = useLanguage();

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) =>
        dispatch({
          type: 'hydrate',
          saved: raw ? (JSON.parse(raw) as StoredPalette[]).map(migratePalette) : [],
        }),
      )
      .catch((error) => {
        console.warn('Could not read saved palettes:', error);
        dispatch({ type: 'hydrate', saved: [] });
      });
  }, []);

  const [sliderMode, setSliderMode] = useStoredMode<SliderMode>(SLIDER_MODE_KEY, 'hsv', 'hsl');
  const [wheelMode, setWheelMode] = useStoredMode<WheelMode>(
    'colorixer:wheel-mode:v1',
    'disc',
    'triangle',
  );

  useEffect(() => {
    if (!state.hydrated) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state.saved)).catch((error) =>
      console.warn('Could not store saved palettes:', error),
    );
  }, [state.saved, state.hydrated]);

  const base = hsvToHex(state.hsv);
  const current = state.saved.find((p) => p.id === state.currentId) ?? null;
  // An open saved palette shows the colors it was saved with
  const computed = useMemo(() => harmonyColors(state.harmony, base), [state.harmony, base]);
  const colors = current?.colors ?? state.image?.colors ?? state.studio?.colors ?? computed;
  const hasCustomSource = current
    ? !!(current.mood || current.studio)
    : !!(state.image || state.studio);
  const activeHarmony = hasCustomSource ? null : state.harmony;
  const kind = current
    ? paletteLabel(current)
    : state.image
      ? t('palette.fromImage', { mood: moodLabel(state.image.mood) })
      : state.studio
        ? studioLabel(state.studio.source)
        : harmonyLabel(state.harmony);

  const setHsv = useCallback((hsv: Hsv) => dispatch({ type: 'setHsv', hsv }), []);
  const setHarmony = useCallback(
    (harmony: ColorHarmonyType) => dispatch({ type: 'setHarmony', harmony }),
    [],
  );

  // Named like a hook by React's rules only; it is a plain callback
  const applyImage = useCallback(
    (image: ImagePalette) => dispatch({ type: 'useImage', image }),
    [],
  );
  const applyStudio = useCallback(
    (palette: StudioPalette) => dispatch({ type: 'useStudio', palette }),
    [],
  );
  const setStudioTool = useCallback(
    (tool: StudioTool) => dispatch({ type: 'setStudioTool', tool }),
    [],
  );
  const setStudioBase = useCallback(
    (color: string) => dispatch({ type: 'setStudioBase', color }),
    [],
  );
  const shadeColor = useCallback((color: string) => dispatch({ type: 'shadeColor', color }), []);
  const save = useCallback(() => {
    const palette: SavedPalette = {
      id: newId(),
      name: nextName(state.saved),
      harmony: state.harmony,
      base,
      colors,
      ...(state.image && { mood: state.image.mood }),
      ...(state.studio && { studio: state.studio.source }),
      createdAt: new Date().toISOString(),
    };
    dispatch({ type: 'save', palette });
    return palette;
  }, [state.saved, state.harmony, state.image, state.studio, base, colors]);
  const load = useCallback(
    (id: string) => {
      dispatch({ type: 'load', id });
      return state.saved.find((p) => p.id === id) ?? null;
    },
    [state.saved],
  );
  const remove = useCallback((id: string) => dispatch({ type: 'remove', id }), []);

  const value = useMemo<PaletteContextValue>(
    () => ({
      hsv: state.hsv,
      harmony: state.harmony,
      sliderMode,
      wheelMode,
      setWheelMode,
      activeHarmony,
      kind,
      image: state.image,
      studio: state.studio,
      studioTool: state.studioTool,
      studioBase: state.studioBase,
      base,
      colors,
      current,
      saved: state.saved,
      setHsv,
      setHarmony,
      setSliderMode,
      useImage: applyImage,
      useStudio: applyStudio,
      setStudioTool,
      setStudioBase,
      shadeColor,
      save,
      load,
      remove,
      locale,
    }),
    [
      locale,
      state.hsv,
      state.harmony,
      sliderMode,
      wheelMode,
      setWheelMode,
      state.saved,
      state.image,
      state.studio,
      state.studioTool,
      state.studioBase,
      activeHarmony,
      kind,
      base,
      colors,
      current,
      setHsv,
      setHarmony,
      setSliderMode,
      applyImage,
      applyStudio,
      setStudioTool,
      setStudioBase,
      shadeColor,
      save,
      load,
      remove,
    ],
  );

  return <PaletteContext.Provider value={value}>{children}</PaletteContext.Provider>;
}

export function usePalette(): PaletteContextValue {
  const value = useContext(PaletteContext);
  if (!value) throw new Error('usePalette must be used inside <PaletteProvider>');
  return value;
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
