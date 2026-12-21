import chroma from 'chroma-js';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, Ellipse, LinearGradient, Polygon, Rect, Stop } from 'react-native-svg';

import { colors as tokens, radius, type } from '@/src/theme/tokens';

interface ScenePreviewProps {
  colors: string[];
  roles: [number, number, number];
  overlayLabel: string;
}

/** Stylized landscape preview showing how 60·30·10 role proportions read in a scene */
export function ScenePreview({ colors, roles, overlayLabel }: ScenePreviewProps) {
  const dom = colors[roles[0]] ?? colors[0] ?? '#685453';
  const sec = colors[roles[1]] ?? colors[1] ?? dom;
  const acc = colors[roles[2]] ?? colors[2] ?? sec;
  const midHill = chroma.mix(dom, sec, 0.25, 'oklab').hex();
  const roof = chroma.mix(dom, '#111318', 0.42, 'oklab').hex();
  const cottageBody = chroma.mix(sec, acc, 0.45, 'oklab').hex();

  const [width, setWidth] = useState(0);
  const w = width > 0 ? width : 379;
  const sunCx = w * 0.8;
  const cottageCx = Math.round(w * 0.264);

  return (
    <View style={styles.frame} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Svg width={width > 0 ? w : '100%'} height={192} viewBox={`0 0 ${w} 192`}>
        <Defs>
          <LinearGradient id="scene-sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={dom} />
            <Stop offset="55%" stopColor={midHill} />
            <Stop offset="100%" stopColor={sec} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={w} height={192} fill="url(#scene-sky)" />
        <Ellipse cx={sunCx} cy={63} rx={44} ry={44} fill={acc} opacity={0.24} />
        <Ellipse cx={sunCx} cy={63} rx={27} ry={27} fill={acc} />
        <Ellipse cx={w * 0.29} cy={169} rx={w * 0.37} ry={63} fill={dom} />
        <Ellipse cx={w * 0.695} cy={171} rx={w * 0.41} ry={59} fill={midHill} />
        <Ellipse cx={w * 0.504} cy={179} rx={w * 0.57} ry={43} fill={sec} />
        <Rect x={cottageCx - 16} y={118} width={32} height={26} rx={2} fill={cottageBody} />
        <Polygon
          points={`${cottageCx - 20},119 ${cottageCx},103 ${cottageCx + 20},119`}
          fill={roof}
        />
        <Rect x={cottageCx - 4} y={126} width={8} height={10} rx={2} fill={acc} />
      </Svg>
      <View style={styles.pill}>
        <Text style={styles.pillText}>{overlayLabel}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    height: 192,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: tokens.lineSubtle,
    overflow: 'hidden',
    backgroundColor: tokens.bgCanvas,
  },
  pill: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: 'rgba(17, 19, 24, 0.8)',
  },
  pillText: {
    ...type.monoTiny,
    color: tokens.textPrimary,
  },
});
