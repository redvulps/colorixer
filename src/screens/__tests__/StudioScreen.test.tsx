import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, within } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import React from 'react';
import { Dimensions, Text } from 'react-native';

import { exportPalette } from '../../hooks/usePaletteActions';
import { usePalette } from '../../state/palettes';
import { renderWithProviders } from '../../testing/renderWithProviders';
import { StudioView } from '../StudioScreen';

jest.mock('../../hooks/usePaletteActions', () => ({
  ...jest.requireActual('../../hooks/usePaletteActions'),
  exportPalette: jest.fn(() => Promise.resolve()),
}));

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
});

function StudioProbe({ layout = 'phone' }: { layout?: 'phone' | 'tablet' | 'desktop' }) {
  const { colors, kind } = usePalette();
  return (
    <>
      <StudioView layout={layout} />
      <Text testID="probe-count">{colors.length}</Text>
      <Text testID="probe-kind">{kind}</Text>
    </>
  );
}

describe('StudioView', () => {
  it('renders 9 shading tones (4↑ · Base · 4↓), inspects tones, and copies HEX', async () => {
    await renderWithProviders(<StudioView layout="phone" />);
    expect(screen.getByText('Ramp · 9 tones (4↑ · Base · 4↓)')).toBeOnTheScreen();
    expect(screen.getByText('Base')).toBeOnTheScreen();
    expect(screen.getByText('+4')).toBeOnTheScreen();
    expect(screen.getByText('-4')).toBeOnTheScreen();
    expect(within(screen.getByTestId('shading-inspect')).getByText('Shadow -2')).toBeOnTheScreen();

    // Selecting +3 updates the inspect bar
    await fireEvent.press(screen.getByTestId('shading-swatch-1'));
    expect(within(screen.getByTestId('shading-inspect')).getByText('Light +3')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('shading-copy-selected'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Copied #/)).toBeOnTheScreen();
  });

  it('toggles B&W mode and switches lighting presets', async () => {
    await renderWithProviders(<StudioView layout="desktop" />);
    await fireEvent.press(screen.getByTestId('shading-mode-bw'));
    expect(screen.getByText('B&W · Values')).toBeOnTheScreen();
    expect(screen.getByText('9 tones · Color + Value (OKLab)')).toBeOnTheScreen();
    expect(screen.getByText('Minimum value step')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('shading-preset-night'));
    expect(screen.getByText('Night lighting')).toBeOnTheScreen();
  });

  it('applies the 9-tone ramp and exports all 9 colors', async () => {
    const onApplied = jest.fn();
    await renderWithProviders(<StudioView layout="phone" onApplied={onApplied} />);

    await fireEvent.press(screen.getByTestId('studio-export-button'));
    await fireEvent.press(screen.getByText('Export to Procreate'));
    expect(exportPalette).toHaveBeenCalledTimes(1);
    expect(jest.mocked(exportPalette).mock.calls[0][1]).toHaveLength(9);

    await fireEvent.press(screen.getByTestId('studio-use-ramp'));
    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Palette applied (Shading · Warm light)')).toBeOnTheScreen();
  });

  it('checks values and applies a balanced palette', async () => {
    const onApplied = jest.fn();
    await renderWithProviders(<StudioView layout="phone" onApplied={onApplied} />);

    await fireEvent.press(screen.getByTestId('studio-tab-values'));
    expect(screen.getByTestId('values-diagnostic')).toBeOnTheScreen();
    expect(screen.getByText('Balanced suggestion')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('studio-apply-values'));
    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Palette applied (Balanced values)')).toBeOnTheScreen();
  });

  it('guides 60·30·10 scene roles, switches light wash, and applies scene palette', async () => {
    const onApplied = jest.fn();
    await renderWithProviders(<StudioView layout="tablet" onApplied={onApplied} />);

    await fireEvent.press(screen.getByTestId('studio-tab-scene'));
    expect(screen.getByText('60% · Dominant')).toBeOnTheScreen();
    expect(screen.getByText('30% · Mid')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('scene-proportion-bar'));
    await fireEvent.press(screen.getByTestId('scene-light-night'));
    await fireEvent.press(screen.getByTestId('studio-apply-scene'));

    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Palette applied (Scene · Night)')).toBeOnTheScreen();
  });

  it('updates the palette store to 9 tones when applying a shading ramp', async () => {
    await renderWithProviders(<StudioProbe />);
    expect(screen.getByTestId('probe-count').props.children).toBe(5);
    await fireEvent.press(screen.getByTestId('studio-use-ramp'));
    expect(screen.getByTestId('probe-count').props.children).toBe(9);
    expect(screen.getByTestId('probe-kind').props.children).toBe('Shading · Warm light');
  });

  it('lets phone users switch base color from quick dots, live sheet HEX input, and clipboard paste', async () => {
    await renderWithProviders(<StudioProbe layout="phone" />);
    await fireEvent.press(screen.getByTestId('studio-quick-dot-2'));
    expect(screen.getByText('#ff2600')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('studio-base-trigger'));
    expect(screen.getByTestId('studio-base-sheet')).toBeOnTheScreen();
    expect(screen.getByTestId('studio-live-preview')).toBeOnTheScreen();
    expect(screen.getByTestId('studio-base-wheel')).toBeOnTheScreen();
    expect(screen.getByTestId('studio-base-slider-h')).toBeOnTheScreen();

    const hexInput = screen.getByTestId('studio-hex-input');
    await fireEvent.changeText(hexInput, '#3a86ff');
    expect(hexInput.props.value).toBe('#3a86ff');

    jest.mocked(Clipboard.getStringAsync).mockResolvedValueOnce(' #4CA66B ');
    await fireEvent.press(screen.getByTestId('studio-hex-paste'));
    expect(Clipboard.getStringAsync).toHaveBeenCalledTimes(1);
    expect(hexInput.props.value).toBe('#4ca66b');
    expect(screen.getByText('Base color set to #4ca66b')).toBeOnTheScreen();

    jest.mocked(Clipboard.getStringAsync).mockResolvedValueOnce('invalid text');
    await fireEvent.press(screen.getByTestId('studio-hex-paste'));
    expect(screen.getByText('No valid color in clipboard')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('studio-base-done'));
    expect(screen.queryByTestId('studio-base-sheet')).toBeNull();
    expect(screen.getByTestId('probe-count').props.children).toBe(5);
  });

  it('shows docked live base picker on wide layouts without altering active palette until applied', async () => {
    await renderWithProviders(<StudioProbe layout="desktop" />);
    expect(screen.getByTestId('studio-base-card')).toBeOnTheScreen();
    expect(screen.getByText('Base color · Live')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('studio-palette-swatch-3'));
    expect(screen.getByTestId('studio-hex-input').props.value).toBe('#ff006d');
    expect(screen.getByTestId('probe-count').props.children).toBe(5);

    jest.mocked(Clipboard.getStringAsync).mockResolvedValueOnce('#e05a47');
    await fireEvent.press(screen.getByTestId('studio-hex-paste'));
    expect(screen.getByTestId('studio-hex-input').props.value).toBe('#e05a47');

    await fireEvent.press(screen.getByTestId('studio-use-ramp'));
    expect(screen.getByTestId('probe-count').props.children).toBe(9);
  });

  it('edits the landscape light separately and restores a cancelled draft', async () => {
    const dimensions = jest.spyOn(Dimensions, 'get').mockReturnValue({
      width: 1205,
      height: 753,
      scale: 1,
      fontScale: 1,
    });
    try {
      await renderWithProviders(<StudioView layout="desktop" />);
      const press = (id: string) =>
        fireEvent.press(screen.getByTestId(id), { nativeEvent: { pageX: 1100, pageY: 150 } });
      const base = screen.getByTestId('studio-hex-input').props.value;
      expect(screen.queryByTestId('studio-light-color')).toBeNull();
      await press('studio-light-menu');
      await press('shading-preset-custom');
      await press('studio-light-color');
      await fireEvent.changeText(screen.getByTestId('studio-light-hex'), '#ff96c8');
      await press('studio-light-apply');
      const center = screen.getByTestId('shading-swatch-4').props.accessibilityLabel;
      expect(center).not.toBe(`Base ${base}`);
      expect(screen.getByText(center)).toBeOnTheScreen();
      await press('shading-swatch-4');
      expect(
        within(screen.getByTestId('shading-inspect')).getByText(center.slice(5)),
      ).toBeOnTheScreen();
      expect(screen.getByText('#FF96C8')).toBeOnTheScreen();
      await press('studio-light-color');
      await fireEvent.changeText(screen.getByTestId('studio-light-hex'), '#334455');
      await press('studio-light-close');
      expect(screen.getByText('#FF96C8')).toBeOnTheScreen();
      expect(screen.getByTestId('studio-hex-input').props.value).toBe(base);
      await press('studio-light-menu');
      await press('shading-preset-night');
      expect(screen.queryByTestId('studio-light-color')).toBeNull();
      expect(screen.getByText('Night lighting')).toBeOnTheScreen();
    } finally {
      dimensions.mockRestore();
    }
  });

  it('fits the base wheel to the space left by landscape controls', async () => {
    const dimensions = jest.spyOn(Dimensions, 'get').mockReturnValue({
      width: 1024,
      height: 600,
      scale: 1,
      fontScale: 1,
    });
    try {
      await renderWithProviders(<StudioView layout="desktop" />);
      expect(screen.getByTestId('studio-column')).toHaveStyle({ flexGrow: 1 });
      expect(screen.queryByTestId('studio-palette-swatch-0')).toBeNull();
      const wheel = screen.getByTestId('studio-base-wheel');
      for (const height of [300, 194]) {
        await fireEvent(screen.getByTestId('studio-wheel-box'), 'layout', {
          nativeEvent: { layout: { height } },
        });
        expect(wheel).toHaveStyle({ height: Math.min(height, 276) });
      }
      expect(screen.getByTestId('studio-use-ramp')).toBeOnTheScreen();
    } finally {
      dimensions.mockRestore();
    }
  });

  it.each([
    ['phone', 560],
    ['tablet', 1020],
    ['desktop', 1020],
  ] as const)('keeps the portrait width limit across tabs on %s', async (layout, expected) => {
    await renderWithProviders(<StudioView layout={layout} />);
    expect(screen.getByTestId('studio-column')).toHaveStyle({ maxWidth: expected });

    await fireEvent.press(screen.getByTestId('studio-tab-values'));
    expect(screen.getByTestId('studio-column')).toHaveStyle({ maxWidth: expected });

    await fireEvent.press(screen.getByTestId('studio-tab-scene'));
    expect(screen.getByTestId('studio-column')).toHaveStyle({ maxWidth: expected });
  });
});
