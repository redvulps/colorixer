import React, { useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Stop } from 'react-native-svg';

import { StudioSlider } from '@/src/components/StudioSlider';
import { t } from '@/src/i18n';
import { radius, colors as tokens, type } from '@/src/theme/tokens';
import {
  linearRgb,
  lookNumbers,
  type Material,
  type MaterialName,
  materialName,
  MATERIALS,
  NEUTRAL_LOOK,
  shownColor,
  type Vec3,
} from '@/src/utils/sphereScene';

const NAMES = Object.keys(MATERIALS) as MaterialName[];
const WHITE = '#ffffff';
const TILE = 72;
const GAP = 6;
/** Light on the paint from the lit side to the shadow, and on metal from its top to its bottom */
const PAINT = [2.2, 1.8, 1.05, 0.4, 0.16];
const METAL = [0.18, 0.13, 0.08, 0.3, 0.34, 0.16];
/** The same as paint where light goes in, for red, green and blue, as sphereScene.ts gives them */
const INSIDE = {
  skin: [
    [2.2, 2.01, 1.93],
    [1.82, 1.69, 1.63],
    [1.07, 0.98, 0.95],
    [0.45, 0.39, 0.38],
    [0.19, 0.17, 0.16],
  ],
  wax: [
    [2.03, 2.27, 2.14],
    [1.66, 1.87, 1.78],
    [1.06, 1.11, 1.03],
    [0.53, 0.48, 0.42],
    [0.27, 0.22, 0.18],
  ],
  marble: [
    [2.15, 2.19, 2.08],
    [1.75, 1.79, 1.71],
    [1.08, 1.05, 0.99],
    [0.5, 0.43, 0.4],
    [0.23, 0.18, 0.16],
  ],
};
/** Mirrored lamp of each material: radius, share of it at full strength, and strength */
const SHINE = {
  matte: null,
  satin: [13, 0, 0.6],
  glossy: [5.5, 0.85, 0.85],
  metal: [9.5, 0.5, 1],
  skin: [13, 0, 0.5],
  wax: [12, 0, 0.65],
  marble: [6, 0.8, 0.8],
} as const satisfies Record<MaterialName, readonly [number, number, number] | null>;

interface ShadingMaterialProps {
  material: Material;
  base: string;
  onChange: (material: Material) => void;
}

/** Material settings of the shading studio */
export function ShadingMaterial({ material, base, onChange }: ShadingMaterialProps) {
  const selected = materialName(material);
  const row = useRef<React.ComponentRef<typeof ScrollView>>(null);
  /** Shows the tile with its neighbors. A mouse cannot swipe to the ones past the edge. */
  const reveal = (name: MaterialName, animated: boolean) =>
    row.current?.scrollTo({ x: Math.max(0, NAMES.indexOf(name) - 2) * (TILE + GAP), animated });
  return (
    <>
      <ScrollView
        ref={row}
        horizontal
        onContentSizeChange={() => reveal(selected, false)}
        showsHorizontalScrollIndicator={false}
        accessibilityRole="radiogroup"
        style={styles.tiles}
        contentContainerStyle={styles.tileRow}
      >
        {NAMES.map((name) => {
          const active = name === selected;
          return (
            <Pressable
              key={name}
              testID={`studio-material-${name}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={t(`studio.material.${name}`)}
              onPress={() => {
                onChange(MATERIALS[name]);
                reveal(name, true);
              }}
              style={[styles.tile, active && styles.tileActive]}
            >
              <MaterialBall name={name} base={base} />
              <Text
                numberOfLines={1}
                style={[type.labelTab, { color: active ? tokens.textStrong : tokens.textMuted }]}
              >
                {t(`studio.material.${name}`)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <StudioSlider
        testID="studio-gloss"
        label={t('studio.gloss')}
        value={material.gloss}
        onChange={(gloss) => onChange({ ...material, gloss })}
      />
      {material.inside && (
        <StudioSlider
          testID="studio-depth"
          label={t('studio.depth')}
          value={material.inside.depth}
          onChange={(depth) => onChange({ ...material, inside: { ...material.inside!, depth } })}
        />
      )}
      <Text style={styles.caption}>{t(`studio.materialCaption.${selected}`)}</Text>
    </>
  );
}

/** Sketch of a material in the base color. Tracing all of them would hold up the popover. */
function MaterialBall({ name, base }: { name: MaterialName; base: string }) {
  const { metal } = MATERIALS[name];
  const stops = useMemo(() => {
    const look = lookNumbers({ base, light: WHITE, sky: WHITE }, NEUTRAL_LOOK);
    const color = linearRgb(base);
    // The coat keeps black paint from looking flat
    const mirrored = metal ? 0 : 0.012;
    const steps = name in INSIDE ? INSIDE[name as keyof typeof INSIDE] : metal ? METAL : PAINT;
    return steps.map((light, i) => (
      <Stop
        key={i}
        offset={i / (steps.length - 1)}
        stopColor={shownColor(
          color.map(
            (v, k) => v * (typeof light === 'number' ? light : light[k]) + mirrored,
          ) as Vec3,
          look,
        )}
      />
    ));
  }, [base, metal, name]);
  const shine = SHINE[name];
  // On the web every gradient on the page shares one set of ids
  const [body, lamp] = [`studio-material-${name}`, `studio-shine-${name}`];
  return (
    <Svg width={52} height={52} viewBox="0 0 52 52">
      <Defs>
        {metal ? (
          <LinearGradient id={body} x1="0" y1="0" x2="0" y2="1">
            {stops}
          </LinearGradient>
        ) : (
          <RadialGradient id={body} gradientUnits="userSpaceOnUse" cx={18} cy={16} r={40}>
            {stops}
          </RadialGradient>
        )}
        {shine && (
          <RadialGradient id={lamp}>
            <Stop offset={shine[1]} stopColor={WHITE} stopOpacity={shine[2]} />
            <Stop offset={1} stopColor={WHITE} stopOpacity={0} />
          </RadialGradient>
        )}
      </Defs>
      <Circle cx={26} cy={26} r={25.5} fill={`url(#${body})`} stroke={tokens.lineDefault} />
      {shine && <Circle cx={19} cy={18} r={shine[0]} fill={`url(#${lamp})`} />}
    </Svg>
  );
}

const styles = StyleSheet.create({
  // Runs to the edges of the card, so a cut tile shows there are more
  tiles: {
    marginHorizontal: -15,
  },
  tileRow: {
    gap: GAP,
    paddingHorizontal: 15,
  },
  tile: {
    width: TILE,
    height: 88,
    alignItems: 'center',
    paddingTop: 8,
    gap: 6,
    borderRadius: radius.md,
  },
  tileActive: {
    backgroundColor: tokens.surfaceSegmentOn,
  },
  caption: {
    ...type.caption,
    color: tokens.textMuted,
  },
});
