import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import {
  loadPalettes,
  resetPalettes,
  type SavedPalette,
  SLIDER_MODE_KEY,
  STORAGE_KEY,
  usePalette,
} from '../palettes';

/** Opens the app: nothing in memory, and what the device keeps is read */
async function renderStore() {
  resetPalettes();
  const hook = await renderHook(() => usePalette());
  await act(loadPalettes);
  return hook;
}

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('palette store', () => {
  it('starts with the analogous palette of red', async () => {
    const { result } = await renderStore();
    expect(result.current.base).toBe('#ff0000');
    expect(result.current.harmony).toBe('analogous');
    expect(result.current.colors).toEqual(['#ff0000', '#ff002d', '#ff2600', '#ff006d', '#ff4d00']);
    expect(result.current.current).toBeNull();
  });

  it('remembers the wheel independently of the sliders and current palette', async () => {
    const { result, unmount } = await renderStore();
    expect(result.current.wheelMode).toBe('disc');
    await act(async () => {
      result.current.save();
      result.current.setWheelMode('triangle');
    });
    expect(result.current.current).not.toBeNull();
    await unmount();
    const next = await renderStore();
    expect(next.result.current.wheelMode).toBe('triangle');
    expect(next.result.current.sliderMode).toBe('hsv');
  });

  it('names saved palettes in order and opens the newest', async () => {
    const { result } = await renderStore();

    await act(async () => result.current.setHarmony('square'));
    let first!: SavedPalette;
    await act(async () => {
      first = result.current.save();
    });
    expect(first).toMatchObject({ name: 'Palette 1', harmony: 'square', base: '#ff0000' });
    expect(result.current.current?.id).toBe(first.id);

    // Any change leaves the saved palette
    await act(async () => result.current.setHarmony('triadic'));
    expect(result.current.current).toBeNull();

    await act(async () => {
      result.current.save();
    });
    expect(result.current.saved.map((p) => p.name)).toEqual(['Palette 2', 'Palette 1']);
  });

  it('opens a saved palette back in the editor', async () => {
    const { result } = await renderStore();

    await act(async () => result.current.setHsv([120, 1, 0.5]));
    await act(async () => result.current.setHarmony('complementary'));
    let saved!: SavedPalette;
    await act(async () => {
      saved = result.current.save();
    });

    await act(async () => result.current.setHsv([0, 1, 1]));
    await act(async () => result.current.setHarmony('analogous'));
    await act(async () => {
      result.current.load(saved.id);
    });

    expect(result.current.base).toBe('#008000');
    expect(result.current.harmony).toBe('complementary');
    expect(result.current.colors).toEqual(['#008000', '#80000c', '#104010', '#d54754', '#80ff80']);
    expect(result.current.current?.name).toBe('Palette 1');
  });

  it('deletes a palette and closes it in the editor', async () => {
    const { result } = await renderStore();
    let saved!: SavedPalette;
    await act(async () => {
      saved = result.current.save();
    });

    await act(async () => result.current.remove(saved.id));

    expect(result.current.saved).toEqual([]);
    expect(result.current.current).toBeNull();
  });

  it('opens a palette from an image until the color or harmony changes', async () => {
    const { result } = await renderStore();
    const colors = ['#e63946', '#ffb703', '#2a9d8f', '#457b9d', '#1d3557'];
    await act(async () => result.current.useImage({ colors, mood: 'vibrant', name: 'photo.jpg' }));
    expect(result.current.colors).toEqual(colors);
    expect(result.current.base).toBe('#e63946');
    expect(result.current.kind).toBe('Image · Vibrant');
    expect(result.current.activeHarmony).toBeNull();

    let saved!: SavedPalette;
    await act(async () => {
      saved = result.current.save();
    });
    expect(saved).toMatchObject({ colors, mood: 'vibrant', base: '#e63946' });
    expect(result.current.kind).toBe('Image · Vibrant');

    // Picking the harmony already in place still leaves the image palette
    await act(async () => result.current.setHarmony(result.current.harmony));
    expect(result.current.activeHarmony).toBe('analogous');
    expect(result.current.kind).toBe('Analogous');
    expect(result.current.colors[0]).toBe('#e63946');
    expect(result.current.colors).not.toEqual(colors);
  });

  it('stores the slider mode and reads it on the next start', async () => {
    const first = await renderStore();
    expect(first.result.current.sliderMode).toBe('hsv');
    await act(async () => first.result.current.setSliderMode('hsl'));
    expect(first.result.current.sliderMode).toBe('hsl');
    await waitFor(async () => expect(await AsyncStorage.getItem(SLIDER_MODE_KEY)).toBe('hsl'));
    await first.unmount();

    const second = await renderStore();
    await waitFor(() => expect(second.result.current.sliderMode).toBe('hsl'));
  });

  it('keeps the colors of palettes saved by the first versions', async () => {
    await AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          id: 'old',
          name: 'Antiga',
          harmony: 'tetratriadic',
          base: '#ff0000',
          createdAt: '2026-10-01T10:00:00.000Z',
        },
      ]),
    );
    const { result } = await renderStore();
    await waitFor(() => expect(result.current.saved).toHaveLength(1));
    const [old] = result.current.saved;
    expect(old.harmony).toBe('square');
    expect(old.colors).toEqual(['#ff0000', '#80ff00', '#00ffff', '#7f00ff']);

    // Open, it shows the colors it was saved with; any change goes back to the rules
    await act(async () => {
      result.current.load('old');
    });
    expect(result.current.colors).toEqual(['#ff0000', '#80ff00', '#00ffff', '#7f00ff']);
    await act(async () => result.current.setHsv([0, 1, 0.9]));
    expect(result.current.colors).toHaveLength(5);
  });

  it('opens a palette from Studio, saves it with its source, and shades a pinned color', async () => {
    const { result } = await renderStore();
    const ramp = [
      '#fff1d6',
      '#ffd69e',
      '#f9b27a',
      '#ee845d',
      '#e05a47',
      '#be3d4c',
      '#96294a',
      '#6b1b42',
      '#3d1130',
    ];
    await act(async () =>
      result.current.useStudio({
        colors: ramp,
        base: '#e05a47',
        source: { kind: 'shading', preset: 'warm' },
      }),
    );
    expect(result.current.colors).toEqual(ramp);
    expect(result.current.activeHarmony).toBeNull();
    expect(result.current.kind).toBe('Shading · Warm light');

    let saved!: SavedPalette;
    await act(async () => {
      saved = result.current.save();
    });
    expect(saved.studio).toEqual({ kind: 'shading', preset: 'warm' });
    expect(saved.colors).toHaveLength(9);

    await act(async () => result.current.shadeColor('#3b82f6'));
    expect(result.current.studioBase).toBe('#3b82f6');
    expect(result.current.studioTool).toBe('shading');

    await act(async () => result.current.setHsv([120, 1, 0.5]));
    expect(result.current.studioBase).toBeNull();
    expect(result.current.activeHarmony).toBe('analogous');
  });

  it('updates studioBase without altering the main palette and clears on setHsv', async () => {
    const { result } = await renderStore();
    const initialColors = [...result.current.colors];
    expect(result.current.studioBase).toBeNull();

    await act(async () => result.current.setStudioBase('#3a86ff'));
    expect(result.current.studioBase).toBe('#3a86ff');
    expect(result.current.base).toBe('#ff0000');
    expect(result.current.colors).toEqual(initialColors);

    await act(async () => result.current.setHsv([200, 0.5, 0.8]));
    expect(result.current.studioBase).toBeNull();
  });

  it('stores saved palettes and reads them on the next start', async () => {
    const first = await renderStore();
    await act(async () => {
      first.result.current.save();
    });
    await waitFor(async () => {
      const stored = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? '[]');
      expect(stored).toHaveLength(1);
    });
    await first.unmount();

    const second = await renderStore();
    await waitFor(() =>
      expect(second.result.current.saved.map((p) => p.name)).toEqual(['Palette 1']),
    );
  });

  it('keeps a palette saved before the stored ones are read', async () => {
    const first = await renderStore();
    await act(async () => first.result.current.save());
    await first.unmount();

    resetPalettes();
    const { result } = await renderHook(() => usePalette());
    await act(async () => result.current.save());
    // Until they are read, nothing may be written over them
    expect(JSON.parse((await AsyncStorage.getItem(STORAGE_KEY))!)).toHaveLength(1);
    await act(loadPalettes);
    expect(result.current.saved).toHaveLength(2);
    expect(JSON.parse((await AsyncStorage.getItem(STORAGE_KEY))!)).toHaveLength(2);
  });

  it('does not erase the stored palettes when they cannot be read', async () => {
    await AsyncStorage.setItem(STORAGE_KEY, '[{"id": "cut');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = await renderStore();
    expect(result.current.saved).toEqual([]);
    expect(await AsyncStorage.getItem(STORAGE_KEY)).toBe('[{"id": "cut');
    warn.mockRestore();
  });
});
