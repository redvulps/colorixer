import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
/** Light on the paint from the lit side to the shadow, and on metal from its top to its bottom */
const PAINT = [2.2, 1.8, 1.05, 0.4, 0.16];
const METAL = [0.18, 0.13, 0.08, 0.3, 0.34, 0.16];
/** Mirrored lamp of each material: radius, share of it at full strength, and strength */
const SHINE = {
  matte: null,
  satin: [13, 0, 0.6],
  glossy: [5.5, 0.85, 0.85],
  metal: [9.5, 0.5, 1],
} as const satisfies Record<MaterialName, readonly [number, number, number] | null>;

interface ShadingMaterialProps {
  material: Material;
  base: string;
  onChange: (material: Material) => void;
}

/** Material settings of the shading studio */
export function ShadingMaterial({ material, base, onChange }: ShadingMaterialProps) {
  const selected = materialName(material);
  return (
    <>
      <View style={styles.row} accessibilityRole="radiogroup">
        {NAMES.map((name) => {
          const active = name === selected;
          return (
            <Pressable
              key={name}
              testID={`studio-material-${name}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={t(`studio.material.${name}`)}
              onPress={() => onChange(MATERIALS[name])}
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
      </View>
      <StudioSlider
        testID="studio-gloss"
        label={t('studio.gloss')}
        value={material.gloss}
        onChange={(gloss) => onChange({ ...material, gloss })}
      />
      <Text style={styles.caption}>{t(`studio.materialCaption.${selected}`)}</Text>
    </>
  );
}

/** Sketch of a material in the base color. Tracing four of them would hold up the popover. */
function MaterialBall({ name, base }: { name: MaterialName; base: string }) {
  const { metal } = MATERIALS[name];
  const stops = useMemo(() => {
    const look = lookNumbers({ base, light: WHITE, sky: WHITE }, NEUTRAL_LOOK);
    const color = linearRgb(base);
    // The coat keeps black paint from looking flat
    const mirrored = metal ? 0 : 0.012;
    const steps = metal ? METAL : PAINT;
    return steps.map((light, i) => (
      <Stop
        key={i}
        offset={i / (steps.length - 1)}
        stopColor={shownColor(color.map((v) => v * light + mirrored) as Vec3, look)}
      />
    ));
  }, [base, metal]);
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
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  tile: {
    width: 72,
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
