import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ChevronDownIcon } from '@/src/components/icons';
import { StudioSlider } from '@/src/components/StudioSlider';
import { t } from '@/src/i18n';
import { radius, colors as tokens, type } from '@/src/theme/tokens';
import { LIGHT_COLORS, SHADING_PRESETS, type ShadingPreset } from '@/src/utils/studio';

type Choice = ShadingPreset | 'custom';

interface ShadingLightProps {
  selected: Choice;
  light: string;
  size: number;
  ambient: number;
  caption: string | null;
  onPreset: (choice: Choice) => void;
  onPickColor: () => void;
  onSize: (size: number) => void;
  onAmbient: (ambient: number) => void;
}

/** Light settings of the shading studio */
export function ShadingLight({
  selected,
  light,
  size,
  ambient,
  caption,
  onPreset,
  onPickColor,
  onSize,
  onAmbient,
}: ShadingLightProps) {
  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.presets}
        contentContainerStyle={styles.presetRow}
      >
        {([...SHADING_PRESETS, 'custom'] as const).map((choice) => {
          const active = choice === selected;
          return (
            <Pressable
              key={choice}
              testID={`shading-preset-${choice}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={() => onPreset(choice)}
              style={[styles.chip, active && styles.chipActive]}
            >
              <View
                style={[
                  styles.dot,
                  { backgroundColor: choice === 'custom' ? light : LIGHT_COLORS[choice] },
                ]}
              />
              <Text
                style={[type.labelPill, { color: active ? tokens.textStrong : tokens.textMuted }]}
              >
                {t(`studio.preset.${choice}`)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={styles.row}>
        <Text style={styles.label}>{t('studio.lightColor')}</Text>
        <Pressable
          testID="studio-light-color"
          accessibilityRole="button"
          accessibilityLabel={t('studio.lightColor')}
          accessibilityValue={{ text: light }}
          hitSlop={5}
          onPress={onPickColor}
          style={styles.color}
        >
          <View style={[styles.swatch, { backgroundColor: light }]} />
          <Text style={styles.hex}>{light}</Text>
          <ChevronDownIcon size={14} color={tokens.textMuted} />
        </Pressable>
      </View>
      <StudioSlider
        testID="studio-light-size"
        label={t('studio.lightSize')}
        value={size}
        onChange={onSize}
      />
      <StudioSlider
        testID="studio-ambient"
        label={t('studio.ambient')}
        value={ambient}
        onChange={onAmbient}
      />
      {caption && <Text style={styles.caption}>{caption}</Text>}
    </>
  );
}

const styles = StyleSheet.create({
  // Runs to the edges of the card, so a cut chip shows there are more
  presets: {
    marginHorizontal: -15,
  },
  presetRow: {
    gap: 8,
    paddingHorizontal: 15,
  },
  chip: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: radius.full,
    backgroundColor: tokens.surfaceField,
  },
  chipActive: {
    backgroundColor: tokens.surfaceSegmentOn,
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    ...type.caption,
    color: tokens.textSecondary,
  },
  color: {
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
    backgroundColor: tokens.surfaceField,
  },
  swatch: {
    width: 14,
    height: 14,
    borderRadius: 4,
  },
  hex: {
    ...type.monoValue,
    color: tokens.textPrimary,
  },
  caption: {
    ...type.caption,
    color: tokens.textMuted,
  },
});
