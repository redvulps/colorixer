import React, { useMemo, useRef, useState } from 'react';
import {
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
  PanResponder,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { colors, shadows, type } from '@/src/theme/tokens';

const THUMB = 20;

interface StudioSliderProps {
  label: string;
  /** Fraction 0..1 */
  value: number;
  /** Track gradient stops left-to-right */
  stops?: string[];
  onChange: (value: number) => void;
  testID?: string;
  labelWidth?: number;
  stacked?: boolean;
}

/** Percent slider matching Colorixer's ChannelSlider aesthetic, for Studio parameters */
export function StudioSlider({
  label,
  value,
  stops = [],
  onChange,
  testID,
  labelWidth = 104,
  stacked = false,
}: StudioSliderProps) {
  const [width, setWidth] = useState(0);
  const latest = useRef({ width, onChange });
  latest.current = { width, onChange };
  const origin = useRef(0);

  const responder = useMemo(() => {
    const pick = (x: number) => {
      const { width: w, onChange: change } = latest.current;
      if (w <= THUMB) return;
      const fraction = Math.min(Math.max((x - THUMB / 2) / (w - THUMB), 0), 1);
      change(fraction);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        origin.current = e.nativeEvent.locationX;
        pick(origin.current);
      },
      onPanResponderMove: (_, g) => pick(origin.current + g.dx),
    });
  }, []);

  const onAccessibilityAction = (e: AccessibilityActionEvent) => {
    const delta = e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05;
    onChange(Math.min(Math.max(value + delta, 0), 1));
  };

  const percent: `${number}%` = `${Math.round(value * 100)}%`;
  const gradId = `studio-track-${testID ?? label.replace(/\W+/g, '-')}`;

  return (
    <View style={stacked ? undefined : styles.row}>
      {stacked ? (
        <View style={styles.heading}>
          <Text style={[styles.label, { flexShrink: 1 }]}>{label}</Text>
          <Text style={styles.valueText}>{percent}</Text>
        </View>
      ) : (
        <Text style={[styles.label, { width: labelWidth }]} numberOfLines={1}>
          {label}
        </Text>
      )}
      <View
        testID={testID}
        style={[styles.hitArea, !stacked && { flex: 1 }]}
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: percent }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={onAccessibilityAction}
        {...responder.panHandlers}
      >
        {stacked ? (
          <View pointerEvents="none" style={styles.track}>
            <View
              style={{
                height: 7,
                borderRadius: 4,
                width: percent,
                backgroundColor: colors.accentFocus,
              }}
            />
          </View>
        ) : (
          width > 0 && (
            <Svg width={width} height={10} pointerEvents="none">
              <Defs>
                <LinearGradient id={gradId} x1="0" y1="0" x2="1" y2="0">
                  {stops.map((color, i) => (
                    <Stop
                      key={`${color}-${i}`}
                      offset={stops.length > 1 ? i / (stops.length - 1) : 0}
                      stopColor={color}
                    />
                  ))}
                </LinearGradient>
              </Defs>
              <Rect width={width} height={10} rx={5} fill={`url(#${gradId})`} />
            </Svg>
          )
        )}
        <View
          pointerEvents="none"
          style={[styles.thumb, { left: value * Math.max(width - THUMB, 0) }]}
        />
      </View>
      {!stacked && (
        <View style={styles.valueBox}>
          <Text style={styles.valueText}>{percent}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 4 },
  track: { height: 7, borderRadius: 4, backgroundColor: colors.lineDefault },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 32,
  },
  label: {
    ...type.caption,
    color: colors.textSecondary,
  },
  hitArea: {
    height: 32,
    justifyContent: 'center',
  },
  thumb: {
    position: 'absolute',
    top: (32 - THUMB) / 2,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: '#FFFFFF',
    ...shadows.thumb,
  },
  valueBox: {
    width: 54,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.lineSubtle,
    backgroundColor: colors.surfaceField,
    alignItems: 'center',
    justifyContent: 'center',
  },
  valueText: {
    ...type.monoSmall,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
});
