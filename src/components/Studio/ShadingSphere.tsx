import React from 'react';
import Svg, { Circle, Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';

import type { Highlight } from '@/src/utils/sphereScene';

interface ShadingSphereProps {
  /** The 9 tones, +4 to -4 */
  tones: string[];
  size: number;
  lightSize: number;
  highlight: Highlight;
}

/** Drawn sphere, for devices whose GPU cannot run the path tracer */
export function ShadingSphere({ tones, size, lightSize, highlight }: ShadingSphereProps) {
  const r = size / 2;
  const cx = r + highlight.x * r;
  const cy = r + highlight.y * r;
  const spread = 0.08 + 0.4 * lightSize;
  return (
    <Svg width={size} height={size + 16} viewBox={`0 0 ${size} ${size + 16}`}>
      <Defs>
        <RadialGradient
          id="studio-sphere"
          gradientUnits="userSpaceOnUse"
          cx={cx}
          cy={cy}
          r={r * (1 + Math.hypot(highlight.x, highlight.y))}
          fx={cx}
          fy={cy}
        >
          {tones.map((tone, i) => (
            <Stop
              key={i}
              offset={i === 0 ? 0 : i === 8 ? 1 : 0.52 + (spread * (i - 4)) / 4}
              stopColor={tone}
            />
          ))}
        </RadialGradient>
      </Defs>
      <Ellipse
        cx={r - highlight.x * size * 0.1}
        cy={size + 2}
        rx={r * 0.86}
        ry={7 + lightSize * 3}
        fill="#040507"
        opacity={0.85 - lightSize * 0.35}
      />
      <Circle cx={r} cy={r} r={r} fill="url(#studio-sphere)" />
    </Svg>
  );
}
