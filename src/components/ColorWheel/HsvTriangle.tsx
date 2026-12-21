import React, { useRef } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Svg, { Circle, Polygon, Rect } from 'react-native-svg';

import { HEIGHT, INNER, marker, RADIUS, triangleColor } from './triangle';
import { useWheelDrag } from './useWheelDrag';

import { t } from '@/src/i18n';
import { usePalette } from '@/src/state/palettes';
import { hsvToHex } from '@/src/utils/color';
import { hueToRyb, rybToHue } from '@/src/utils/ryb';

export function HsvTriangle({ size }: { size: number }) {
  const { hsv, setHsv } = usePalette();
  const [h, s, v] = hsv;
  const ring = useRef(false);
  const handlers = useWheelDrag(size, (dx, dy, start) => {
    const distance = Math.hypot(dx, dy) / size;
    if (start) ring.current = distance >= (INNER + RADIUS) / 2;
    if (ring.current) {
      if (distance > 0) setHsv([rybToHue((Math.atan2(dy, dx) * 180) / Math.PI), s, v]);
    } else setHsv(triangleColor(dx / size, dy / size, hsv));
  });
  const center = size / 2;
  const left = center - (size * RADIUS) / 2;
  const half = (size * HEIGHT) / 2;
  const point = marker(hsv);
  const cursor = { cx: center + point.x * size, cy: center + point.y * size };
  const bar = {
    x: center + INNER * size,
    y: center - 4.5,
    width: (0.5 - INNER) * size,
    height: 9,
    rx: 1,
    rotation: hueToRyb(h),
    originX: center,
    originY: center,
  };
  return (
    <View
      testID="color-wheel"
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={t('wheel.triangle')}
      accessibilityValue={{ text: hsvToHex(hsv) }}
      style={{ width: size, height: size, borderRadius: center }}
      {...handlers}
    >
      <Svg width={size} height={size} pointerEvents="none">
        <Polygon
          points={`${left},${center - half} ${center + size * RADIUS},${center} ${left},${center + half}`}
          fill={hsvToHex([h, 1, 1])}
        />
      </Svg>
      <Image
        pointerEvents="none"
        source={require('@/assets/images/hsv-triangle.png')}
        style={[StyleSheet.absoluteFill, { width: size, height: size }]}
      />
      <Svg width={size} height={size} pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Rect {...bar} fill="none" stroke="#0009" strokeWidth={4} />
        <Rect {...bar} fill="none" stroke="white" strokeWidth={2} />
        <Circle {...cursor} r={9} fill={hsvToHex(hsv)} stroke="#0009" strokeWidth={4} />
        <Circle {...cursor} r={9} fill="none" stroke="white" strokeWidth={2} />
      </Svg>
    </View>
  );
}
