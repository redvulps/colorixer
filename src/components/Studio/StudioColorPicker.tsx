import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ChannelSlider } from '@/src/components/ChannelSlider';
import { ColorWheel } from '@/src/components/ColorWheel';
import { PasteIcon } from '@/src/components/icons';
import { useToast } from '@/src/components/ui';
import { haptic } from '@/src/hooks/usePaletteActions';
import { type MessageKey, t } from '@/src/i18n';
import { colors as tokens, fonts, radius, type } from '@/src/theme/tokens';
import { hexToHsv, type Hsv, hsvToHex, parseColorInput } from '@/src/utils/color';

const RAINBOW = ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ff0000'];
const WHEEL = 132;

/** What the picked color is for */
export type ColorKind = 'base' | 'light' | 'floor';

const HEX_LABEL: Record<ColorKind, MessageKey> = {
  base: 'studio.basePicker.hexInput',
  light: 'studio.lightColor',
  floor: 'studio.floorColor',
};

/** Picks up to 5 representative unique swatches from the active palette (includes base on 9-tone ramps) */
export function pickPaletteSwatches(colors: string[]): string[] {
  const candidates =
    colors.length <= 5
      ? colors
      : Array.from({ length: 5 }, (_, i) => colors[Math.round((i * (colors.length - 1)) / 4)]);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const hex of candidates) {
    const norm = hex.toLowerCase();
    if (!seen.has(norm)) {
      seen.add(norm);
      result.push(norm);
    }
  }
  return result;
}

function sameHex(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

interface HexPasteInputProps {
  value: string;
  onChangeHex: (hex: string) => void;
  kind: ColorKind;
}

/** Editable HEX input pill with inline clipboard Paste button */
export function HexPasteInput({ value, onChangeHex, kind }: HexPasteInputProps) {
  const toast = useToast();
  const [draft, setDraft] = useState<string | null>(null);

  const onChangeText = (text: string) => {
    const trimmed = text.trim();
    const isFullHex = /^#?[0-9a-fA-F]{6}$/.test(trimmed);
    const isFuncColor = /^(?:rgba?|hsla?)\(.+\)$/i.test(trimmed);
    const parsed = isFullHex || isFuncColor ? parseColorInput(trimmed) : null;

    if (parsed) {
      onChangeHex(parsed);
      setDraft(trimmed.length > 7 ? parsed : text);
      return;
    }
    setDraft(text);
  };

  const commit = () => {
    if (draft === null) return;
    const parsed = parseColorInput(draft);
    if (parsed) onChangeHex(parsed);
    setDraft(null);
  };

  const onPaste = async () => {
    try {
      const clip = await Clipboard.getStringAsync();
      const parsed = parseColorInput(clip);
      if (!parsed) {
        toast(t('studio.basePicker.pasteInvalid'));
        return;
      }
      setDraft(null);
      onChangeHex(parsed);
      haptic();
      if (kind === 'base') toast(t('studio.basePicker.pasted', { hex: parsed }));
    } catch {
      toast(t('studio.basePicker.pasteInvalid'));
    }
  };

  return (
    <View style={styles.hexPill}>
      <View style={[styles.hexDot, { backgroundColor: value }]} />
      <TextInput
        testID={kind === 'base' ? 'studio-hex-input' : `studio-${kind}-hex`}
        style={styles.hexInput}
        value={draft ?? value}
        onFocus={() => setDraft(value)}
        onChangeText={onChangeText}
        onSubmitEditing={commit}
        onBlur={commit}
        autoCapitalize="none"
        autoCorrect={false}
        selectTextOnFocus
        maxLength={40}
        returnKeyType="done"
        accessibilityLabel={t(HEX_LABEL[kind])}
      />
      <View style={styles.hexDivider} />
      <Pressable
        testID={kind === 'base' ? 'studio-hex-paste' : `studio-${kind}-paste`}
        accessibilityRole="button"
        accessibilityLabel={t('studio.basePicker.pasteLabel')}
        onPress={() => void onPaste()}
        style={({ pressed }) => [styles.pasteBtn, pressed && styles.pressed]}
      >
        <PasteIcon size={14} color={tokens.accentFocus} />
        <Text style={styles.pasteLabel}>{t('studio.basePicker.paste')}</Text>
      </Pressable>
    </View>
  );
}

interface StudioColorPickerProps {
  kind: ColorKind;
  value: string;
  swatches: string[];
  onChange: (hex: string) => void;
}

/** Swatches, color wheel and H/S/V sliders of a Studio popover */
export function StudioColorPicker({ kind, value, swatches, onChange }: StudioColorPickerProps) {
  // Grays and black have no hue in HEX, so the picker remembers the one in use
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value));
  const emitted = useRef(value.toLowerCase());
  useEffect(() => {
    if (sameHex(value, emitted.current)) return;
    emitted.current = value.toLowerCase();
    setHsv(hexToHsv(value));
  }, [value]);

  const change = (next: Hsv) => {
    setHsv(next);
    emitted.current = hsvToHex(next).toLowerCase();
    onChange(emitted.current);
  };
  const [h, s, v] = hsv;
  const slider = { compact: true, idPrefix: `studio-${kind}`, testIDPrefix: `studio-${kind}-` };

  return (
    <View style={styles.picker}>
      <View style={styles.swatches}>
        {swatches.map((hex, i) => {
          const active = sameHex(hex, value);
          return (
            <Pressable
              key={hex}
              testID={`studio-${kind}-swatch-${i}`}
              accessibilityRole="button"
              accessibilityLabel={hex}
              accessibilityState={{ selected: active }}
              onPress={() => onChange(hex)}
              hitSlop={{ top: 6, bottom: 6 }}
              style={[
                styles.swatch,
                { backgroundColor: hex },
                active ? styles.swatchActive : styles.swatchInactive,
              ]}
            />
          );
        })}
      </View>
      <View style={styles.controls}>
        <ColorWheel
          testID={`studio-${kind}-wheel`}
          size={WHEEL}
          hsv={hsv}
          colors={[value]}
          showSpokes={false}
          onChange={(hue, sat) => change([hue, sat, v])}
        />
        <View style={styles.sliders}>
          <ChannelSlider
            {...slider}
            channel="h"
            value={h}
            stops={RAINBOW}
            onChange={(hue) => change([hue, s, v])}
          />
          <ChannelSlider
            {...slider}
            channel="s"
            value={s}
            stops={[hsvToHex([h, 0, v]), hsvToHex([h, 1, v])]}
            onChange={(sat) => change([h, sat, v])}
          />
          <ChannelSlider
            {...slider}
            channel="v"
            value={v}
            stops={['#000000', hsvToHex([h, s, 1])]}
            onChange={(val) => change([h, s, val])}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hexPill: {
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 10,
    paddingRight: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
    backgroundColor: tokens.surfaceField,
  },
  hexDot: {
    width: 14,
    height: 14,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  hexInput: {
    ...type.monoValue,
    width: 62,
    paddingHorizontal: 0,
    paddingVertical: 0,
    includeFontPadding: false,
    color: tokens.textPrimary,
  },
  hexDivider: {
    width: 1,
    height: 16,
    backgroundColor: tokens.lineDefault,
  },
  pasteBtn: {
    height: 26,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
    borderRadius: 4,
    backgroundColor: tokens.surfaceSelected,
  },
  pasteLabel: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    lineHeight: 16,
    color: tokens.accentFocus,
  },
  picker: {
    gap: 14,
  },
  swatches: {
    flexDirection: 'row',
    gap: 8,
  },
  swatch: {
    flex: 1,
    height: 32,
    borderRadius: radius.sm,
  },
  swatchActive: {
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  swatchInactive: {
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  sliders: {
    flex: 1,
    gap: 12,
  },
  pressed: {
    opacity: 0.75,
  },
});
