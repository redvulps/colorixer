import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Polygon } from 'react-native-svg';

import { HsvTriangle } from './HsvTriangle';

import { ColorWheel } from './index';

import { t } from '@/src/i18n';
import { usePalette } from '@/src/state/palettes';
import { colors as tokens, radius } from '@/src/theme/tokens';

export function ColorPicker({
  size,
  phone = false,
  inset = 0,
}: {
  size: number;
  phone?: boolean;
  inset?: number;
}) {
  const { hsv, colors, setHsv, wheelMode, setWheelMode } = usePalette();
  return (
    <>
      {wheelMode === 'disc' ? (
        <ColorWheel
          size={size}
          hsv={hsv}
          colors={colors}
          onChange={(h, s) => setHsv([h, s, hsv[2]])}
        />
      ) : (
        <HsvTriangle size={size} />
      )}
      <View
        accessibilityRole="tablist"
        style={[styles.switch, phone ? { top: 8, left: 16 } : { top: 20, left: 20 + inset }]}
      >
        {(['disc', 'triangle'] as const).map((mode) => {
          const selected = mode === wheelMode;
          return (
            <Pressable
              key={mode}
              testID={`wheel-mode-${mode}`}
              accessibilityRole="tab"
              accessibilityLabel={t(`wheel.${mode}`)}
              accessibilityState={{ selected }}
              hitSlop={{ top: 6, bottom: 6 }}
              onPress={() => setWheelMode(mode)}
              style={({ pressed }) => [
                styles.button,
                selected && styles.active,
                pressed && !selected && styles.pressed,
              ]}
            >
              <Svg
                width={20}
                height={20}
                fill="none"
                stroke={selected ? tokens.textStrong : tokens.textMuted}
                strokeWidth={1.8}
                strokeLinejoin="round"
              >
                {mode === 'disc' ? (
                  <Circle cx={10} cy={10} r={7} />
                ) : (
                  <Polygon points="5,2 18,10 5,18" />
                )}
              </Svg>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}
const styles = StyleSheet.create({
  switch: {
    position: 'absolute',
    flexDirection: 'row',
    backgroundColor: tokens.surfaceRaised,
    padding: 3,
    borderRadius: radius.md,
  },
  button: {
    width: 37,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
  },
  active: { backgroundColor: tokens.surfaceSegmentOn },
  pressed: { backgroundColor: tokens.surfaceHover },
});
