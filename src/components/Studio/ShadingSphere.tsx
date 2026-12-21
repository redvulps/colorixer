import React, { useState } from 'react';
import { type GestureResponderEvent, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';

import { t } from '@/src/i18n';
import type { ShadingTone } from '@/src/utils/studio';

interface ShadingSphereProps {
  tones: ShadingTone[];
  bw: boolean;
  size?: number;
  lightSize?: number;
  draggable?: boolean;
}

export function ShadingSphere({
  tones,
  bw,
  size = 128,
  lightSize = 0.65,
  draggable = false,
}: ShadingSphereProps) {
  const [direction, setDirection] = useState({ x: -0.18, y: -0.22 });
  const aim = (event: GestureResponderEvent) => {
    const x = event.nativeEvent.locationX / size - 0.5;
    const y = event.nativeEvent.locationY / size - 0.5;
    const scale = Math.max(1, Math.hypot(x, y) / 0.33);
    setDirection({ x: x / scale, y: y / scale });
  };
  const r = size / 2;
  const cx = (0.5 + direction.x) * size;
  const cy = (0.5 + direction.y) * size;
  const gradId = bw ? 'sphere-grad-bw' : 'sphere-grad-color';
  const radius = size * (0.5 + Math.hypot(direction.x, direction.y));
  const spread = 0.08 + 0.4 * lightSize;
  const highlight = size * (0.05 + lightSize * 0.13);
  return (
    <View
      testID={draggable ? 'studio-light-direction' : undefined}
      accessible={draggable}
      accessibilityRole={draggable ? 'adjustable' : undefined}
      accessibilityLabel={draggable ? t('studio.aimLight') : undefined}
      accessibilityActions={draggable ? [{ name: 'increment' }, { name: 'decrement' }] : undefined}
      onAccessibilityAction={(event) => {
        const angle =
          Math.atan2(direction.y, direction.x) +
          ((event.nativeEvent.actionName === 'increment' ? 1 : -1) * Math.PI) / 8;
        setDirection({ x: 0.28 * Math.cos(angle), y: 0.28 * Math.sin(angle) });
      }}
      onStartShouldSetResponder={() => draggable}
      onResponderTerminationRequest={() => false}
      onResponderGrant={aim}
      onResponderMove={aim}
    >
      <Svg
        pointerEvents="none"
        width={size}
        height={size + 16}
        viewBox={`0 0 ${size} ${size + 16}`}
      >
        <Defs>
          <RadialGradient
            id={gradId}
            gradientUnits="userSpaceOnUse"
            cx={cx}
            cy={cy}
            r={radius}
            fx={cx}
            fy={cy}
          >
            {tones.map((tone, i) => {
              const offset = i === 0 ? 0 : i === 8 ? 1 : 0.52 + (spread * (i - 4)) / 4;
              return (
                <Stop key={tone.step} offset={offset} stopColor={bw ? tone.grayHex : tone.hex} />
              );
            })}
          </RadialGradient>
        </Defs>
        <Ellipse
          cx={r - direction.x * size * 0.19}
          cy={size + 2}
          rx={r * 0.86}
          ry={7 + lightSize * 3}
          fill="#040507"
          opacity={0.85 - lightSize * 0.35}
        />
        <Circle cx={r} cy={r} r={r} fill={`url(#${gradId})`} />
        <Ellipse
          cx={cx}
          cy={cy}
          rx={highlight}
          ry={highlight * 0.65}
          transform={`rotate(${-direction.x * direction.y * 640} ${cx} ${cy})`}
          fill={bw ? '#FFFFFF' : tones[0].hex}
          opacity={0.48 - lightSize * 0.35}
        />
      </Svg>
    </View>
  );
}
