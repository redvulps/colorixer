import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import chroma from 'chroma-js';
import * as Clipboard from 'expo-clipboard';
import React from 'react';
import { BackHandler, Text } from 'react-native';

import { exportPalette } from '../../hooks/usePaletteActions';
import { usePalette } from '../../state/palettes';
import { renderWithProviders, setChannel } from '../../testing/renderWithProviders';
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
  it('shows the 9 tones, inspects one and copies its HEX', async () => {
    await renderWithProviders(<StudioView layout="phone" />);
    expect(within(screen.getByTestId('studio-ramp')).getByText('Base')).toBeOnTheScreen();
    expect(screen.getByText('+4')).toBeOnTheScreen();
    expect(screen.getByText('-4')).toBeOnTheScreen();
    expect(screen.queryByTestId('shading-inspect')).toBeNull();

    await fireEvent.press(screen.getByTestId('shading-swatch-1'));
    expect(within(screen.getByTestId('shading-inspect')).getByText('Light +3')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('shading-copy-selected'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Copied #/)).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('shading-swatch-1'));
    expect(screen.queryByTestId('shading-inspect')).toBeNull();
  });

  it('adds the values of the tones in B&W', async () => {
    await renderWithProviders(<StudioView layout="desktop" />);
    expect(screen.queryByText(/9 steps/)).toBeNull();
    await fireEvent.press(screen.getByTestId('shading-mode-bw'));
    expect(screen.getByText(/9 steps · ≥ \d+% each/)).toBeOnTheScreen();
    expect(screen.getByTestId('shading-mode-bw')).toBeChecked();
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

  it('changes the base color from swatches, HEX input and clipboard paste', async () => {
    await renderWithProviders(<StudioProbe />);
    await fireEvent.press(screen.getByTestId('studio-dock-base'));
    await fireEvent.press(screen.getByTestId('studio-base-swatch-3'));
    const hexInput = screen.getByTestId('studio-hex-input');
    expect(hexInput.props.value).toBe('#ff006d');

    await fireEvent.changeText(hexInput, '#3a86ff');
    expect(hexInput.props.value).toBe('#3a86ff');

    jest.mocked(Clipboard.getStringAsync).mockResolvedValueOnce(' #4CA66B ');
    await fireEvent.press(screen.getByTestId('studio-hex-paste'));
    expect(hexInput.props.value).toBe('#4ca66b');
    expect(screen.getByText('Base color set to #4ca66b')).toBeOnTheScreen();

    jest.mocked(Clipboard.getStringAsync).mockResolvedValueOnce('invalid text');
    await fireEvent.press(screen.getByTestId('studio-hex-paste'));
    expect(screen.getByText('No valid color in clipboard')).toBeOnTheScreen();
    // The open palette stays as it was until the ramp is applied
    expect(screen.getByTestId('probe-count').props.children).toBe(5);
  });

  it('keeps the hue while the base color is gray', async () => {
    await renderWithProviders(<StudioView layout="phone" />);
    await fireEvent.press(screen.getByTestId('studio-dock-base'));
    await fireEvent.changeText(screen.getByTestId('studio-hex-input'), '#3a86ff');
    await fireEvent(screen.getByTestId('studio-hex-input'), 'blur');
    await setChannel(screen.getByTestId('studio-base-value-s'), '0');
    expect(screen.getByTestId('studio-hex-input').props.value).toBe('#ffffff');
    await setChannel(screen.getByTestId('studio-base-value-s'), '77');
    expect(screen.getByTestId('studio-base-value-h').props.value).toBe('217°');
  });

  it('bounces the floor color into the tones, most of all in the shadows', async () => {
    await renderWithProviders(<StudioView layout="phone" />);
    const tone = (i: number) =>
      (screen.getByTestId(`shading-swatch-${i}`).props.accessibilityLabel as string).slice(-7);
    const [light, shadow] = [tone(1), tone(7)];
    await fireEvent.press(screen.getByTestId('studio-dock-floor'));
    await fireEvent.changeText(screen.getByTestId('studio-floor-hex'), '#4b86d4');
    const inShadow = chroma.deltaE(tone(7), shadow);
    expect(inShadow).toBeGreaterThan(5);
    expect(chroma.deltaE(tone(1), light)).toBeLessThan(inShadow / 2);
  });

  it('changes the material, which moves the light tones and names itself by the gloss', async () => {
    await renderWithProviders(<StudioView layout="phone" />);
    const label = () => screen.getByTestId('shading-swatch-0').props.accessibilityLabel;
    const satin = label();
    await fireEvent.press(screen.getByTestId('studio-dock-material'));
    expect(screen.getByTestId('studio-material-satin')).toBeChecked();
    await fireEvent.press(screen.getByTestId('studio-material-metal'));
    expect(screen.getByTestId('studio-material-metal')).toBeChecked();
    expect(screen.getByText(/^Mirrors the floor and the sky/)).toBeOnTheScreen();
    expect(screen.getByText('70%')).toBeOnTheScreen();
    // The palette follows once the choice stands
    await waitFor(() => expect(label()).not.toBe(satin));

    await fireEvent.press(screen.getByTestId('studio-material-satin'));
    await waitFor(() => expect(label()).toBe(satin));
    for (let i = 0; i < 20; i++) {
      await fireEvent(screen.getByTestId('studio-gloss'), 'accessibilityAction', {
        nativeEvent: { actionName: 'increment' },
      });
    }
    expect(screen.getByTestId('studio-material-glossy')).toBeChecked();
  });

  it('asks how deep light goes only in materials that let it in', async () => {
    await renderWithProviders(<StudioView layout="phone" />);
    const label = () => screen.getByTestId('shading-swatch-8').props.accessibilityLabel;
    const satin = label();
    await fireEvent.press(screen.getByTestId('studio-dock-material'));
    expect(screen.queryByTestId('studio-depth')).toBeNull();
    await fireEvent.press(screen.getByTestId('studio-material-wax'));
    expect(screen.getByText('80%')).toBeOnTheScreen();
    await waitFor(() => expect(label()).not.toBe(satin));

    const wax = label();
    for (let i = 0; i < 10; i++) {
      await fireEvent(screen.getByTestId('studio-depth'), 'accessibilityAction', {
        nativeEvent: { actionName: 'decrement' },
      });
    }
    expect(screen.getByTestId('studio-material-wax')).toBeChecked();
    await waitFor(() => expect(label()).not.toBe(wax));
    // A new base color reaches these tones too
    const shallow = label();
    await fireEvent.press(screen.getByTestId('studio-dock-base'));
    await fireEvent.changeText(screen.getByTestId('studio-hex-input'), '#4b86d4');
    await waitFor(() => expect(label()).not.toBe(shallow));
  });

  it('edits the light in its popover and goes back to a preset', async () => {
    await renderWithProviders(<StudioView layout="desktop" />);
    await fireEvent.press(screen.getByTestId('studio-dock-light'));
    await fireEvent.press(screen.getByTestId('studio-light-tip'));
    expect(screen.getByText(/^Avoid darkening straight to black/)).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('studio-light-color'));
    await fireEvent.changeText(screen.getByTestId('studio-light-hex'), '#ff96c8');
    await fireEvent.press(screen.getByTestId('studio-light-back'));
    expect(screen.getByTestId('shading-preset-custom')).toBeChecked();
    expect(screen.getByText('#ff96c8')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('shading-preset-night'));
    expect(screen.getByTestId('shading-preset-custom')).not.toBeChecked();
    expect(screen.getByText('#829eff')).toBeOnTheScreen();
  });

  it('opens one popover at a time and closes it from the dock, the stage and Back', async () => {
    await renderWithProviders(<StudioView layout="phone" />);
    await fireEvent.press(screen.getByTestId('studio-dock-tones'));
    await fireEvent.press(screen.getByTestId('studio-dock-light'));
    expect(screen.queryByTestId('studio-popover-tones')).toBeNull();
    await fireEvent.press(screen.getByTestId('studio-dock-light'));
    expect(screen.queryByTestId('studio-popover-light')).toBeNull();

    await fireEvent.press(screen.getByTestId('studio-dock-tones'));
    await fireEvent.press(screen.getByTestId('studio-stage'));
    expect(screen.queryByTestId('studio-popover-tones')).toBeNull();

    const back = jest.spyOn(BackHandler, 'addEventListener');
    await fireEvent.press(screen.getByTestId('studio-dock-floor'));
    const onBack = back.mock.lastCall![1];
    await act(async () => expect(onBack({} as never)).toBe(true));
    expect(screen.queryByTestId('studio-popover-floor')).toBeNull();
    back.mockRestore();
  });

  it('aims the light with accessibility actions, which moves the floor bounce', async () => {
    await renderWithProviders(<StudioView layout="phone" />);
    const label = () => screen.getByTestId('shading-swatch-6').props.accessibilityLabel;
    const before = label();
    const sphere = screen.getByTestId('studio-light-direction');
    for (let i = 0; i < 6; i++) {
      await fireEvent(sphere, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    }
    // The palette follows once the light stops
    await waitFor(() => expect(label()).not.toBe(before));
  });

  it('draws the sphere where the GPU cannot trace it', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await renderWithProviders(<StudioView layout="phone" />);
    await fireEvent(screen.getByTestId('studio-screen'), 'layout', {
      nativeEvent: { layout: { width: 411, height: 830 } },
    });
    const gl = { drawingBufferWidth: 822, createProgram: () => null, createShader: () => null };
    await fireEvent(screen.getByTestId('studio-path-tracer'), 'contextCreate', gl);
    expect(screen.queryByTestId('studio-path-tracer')).toBeNull();
    expect(screen.getByTestId('studio-light-direction')).toBeOnTheScreen();
    warn.mockRestore();
  });

  it.each([
    ['phone', 560],
    ['tablet', 1020],
    ['desktop', 1020],
  ] as const)('keeps the portrait width limit across tabs on %s', async (layout, expected) => {
    await renderWithProviders(<StudioView layout={layout} />);
    await fireEvent.press(screen.getByTestId('studio-tab-values'));
    expect(screen.getByTestId('studio-column')).toHaveStyle({ maxWidth: expected });

    await fireEvent.press(screen.getByTestId('studio-tab-scene'));
    expect(screen.getByTestId('studio-column')).toHaveStyle({ maxWidth: expected });
  });
});
