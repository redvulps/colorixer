import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Dimensions } from 'react-native';

import { measureStudio, renderWithProviders, touchWheel } from '../../testing/renderWithProviders';

import ColorTab from '@/src/app/(tabs)/index';

const before = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };

/** Turns the tablet. Each way up has its own layout, so everything on screen is made again. */
async function turn(way: 'upright' | 'sideways') {
  const [width, height] = way === 'upright' ? [800, 1280] : [1280, 800];
  const size = { width, height, scale: 2, fontScale: 1 };
  await act(async () => Dimensions.set({ window: size, screen: size }));
  // Only the upright layout has Palettes in its top bar
  expect(screen.queryByTestId('view-palettes') === null).toBe(way === 'sideways');
}

async function openTablet() {
  await renderWithProviders(<ColorTab />);
  await turn('upright');
}

const step = (testID: string, actionName: 'increment' | 'decrement') =>
  fireEvent(screen.getByTestId(testID), 'accessibilityAction', { nativeEvent: { actionName } });
const tones = () =>
  Array.from(
    { length: 9 },
    (_, i) => screen.getByTestId(`shading-swatch-${i}`).props.accessibilityLabel,
  );

beforeEach(() => AsyncStorage.clear());
afterAll(() => Dimensions.set(before));

describe('Turning the tablet', () => {
  it('keeps the Studio open with all of its light, material and tone settings', async () => {
    await openTablet();
    await fireEvent.press(screen.getByTestId('view-studio'));
    await measureStudio();
    const first = tones();

    await fireEvent.press(screen.getByTestId('studio-dock-material'));
    await fireEvent.press(screen.getByTestId('studio-material-wax'));
    await step('studio-depth', 'decrement');
    await fireEvent.press(screen.getByTestId('studio-dock-floor'));
    await fireEvent.changeText(screen.getByTestId('studio-floor-hex'), '#4b86d4');
    await fireEvent.press(screen.getByTestId('studio-dock-light'));
    await fireEvent.press(screen.getByTestId('shading-preset-night'));
    await fireEvent.press(screen.getByTestId('studio-dock-tones'));
    await step('slider-contrast', 'increment');
    await fireEvent.press(screen.getByTestId('studio-dock-tones'));
    await step('studio-light-direction', 'increment');
    await fireEvent.press(screen.getByTestId('shading-mode-bw'));
    await waitFor(() => expect(tones()[0]).not.toBe(first[0]));
    // The palette follows once the light stops
    await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
    const chosen = tones();

    for (const way of ['sideways', 'upright'] as const) {
      await turn(way);
      await measureStudio();
      expect(screen.getByTestId('view-studio')).toBeSelected();
      expect(tones()).toEqual(chosen);
      expect(screen.getByTestId('shading-mode-bw')).toBeChecked();
    }

    // Moving the light afterwards changes the light alone
    await touchWheel(screen.getByTestId('studio-light-direction'), 60, 60);
    await waitFor(() => expect(tones()).not.toEqual(chosen));
    await fireEvent.press(screen.getByTestId('studio-dock-floor'));
    expect(screen.getByTestId('studio-floor-hex')).toHaveDisplayValue('#4b86d4');
    await fireEvent.press(screen.getByTestId('studio-dock-material'));
    expect(screen.getByTestId('studio-material-wax')).toBeChecked();
    await fireEvent.press(screen.getByTestId('studio-dock-light'));
    expect(screen.getByTestId('shading-preset-night')).toBeChecked();
  });

  it('keeps the scene settings, also from one Studio tool to the other', async () => {
    await openTablet();
    await fireEvent.press(screen.getByTestId('view-studio'));
    await fireEvent.press(screen.getByTestId('studio-tab-scene'));
    await fireEvent.press(screen.getByTestId('scene-light-night'));

    await turn('sideways');
    await fireEvent.press(screen.getByTestId('studio-tab-values'));
    await fireEvent.press(screen.getByTestId('studio-tab-scene'));
    await fireEvent.press(screen.getByTestId('studio-apply-scene'));
    expect(screen.getByText('Palette applied (Scene · Night)')).toBeOnTheScreen();
  });

  it('goes back to Palettes, which sideways are beside the wheel', async () => {
    await openTablet();
    await fireEvent.press(screen.getByTestId('view-palettes'));
    await turn('sideways');
    expect(screen.getByTestId('view-color')).toBeSelected();
    await turn('upright');
    expect(screen.getByTestId('view-palettes')).toBeSelected();

    // One that was opened sideways is what the person looks at
    await turn('sideways');
    await fireEvent.press(screen.getByTestId('save-button'));
    await fireEvent.press(screen.getByTestId('palette-Palette 1'));
    await turn('upright');
    expect(screen.getByTestId('view-color')).toBeSelected();
  });

  it('keeps Settings open over the view it was opened from', async () => {
    await openTablet();
    await fireEvent.press(screen.getByTestId('view-studio'));
    await fireEvent.press(screen.getByTestId('view-settings'));
    await turn('sideways');
    expect(screen.getByTestId('settings-dialog')).toBeOnTheScreen();
    await turn('upright');
    expect(screen.getByTestId('view-settings')).toBeSelected();
    await turn('sideways');
    await fireEvent.press(screen.getAllByLabelText('Close')[0]);
    expect(screen.getByTestId('view-studio')).toBeSelected();
  });
});
