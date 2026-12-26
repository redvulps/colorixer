import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ScenePreview } from './ScenePreview';

import { StudioSlider } from '@/src/components/StudioSlider';
import { Overline, useToast } from '@/src/components/ui';
import { haptic } from '@/src/hooks/usePaletteActions';
import { t } from '@/src/i18n';
import { studioLabel, usePalette } from '@/src/state/palettes';
import { useScene } from '@/src/state/workspace';
import { colors as tokens, control, radius, type } from '@/src/theme/tokens';
import { inkOn } from '@/src/utils/color';
import {
  applySceneWash,
  defaultSceneRoles,
  SCENE_LIGHTS,
  type SceneLight,
} from '@/src/utils/studio';

const set = useScene.setState;
const swapRoles = () => set(({ roleOffset }) => ({ roleOffset: roleOffset + 1 }));

interface ScenePanelProps {
  onApplied?: () => void;
}

const LIGHT_STOP: Record<SceneLight, string> = {
  original: tokens.surfaceSegmentOn,
  sunset: '#ff8c42',
  night: '#2a4494',
  morning: '#8fd3f4',
  overcast: '#8d96a6',
};

/** 60·30·10 composition guide paired with an OKLab scene-light wash to unify any palette */
export function ScenePanel({ onApplied }: ScenePanelProps) {
  const { colors, useStudio: applyStudio } = usePalette();
  const toast = useToast();

  const { light, intensity, roleOffset } = useScene();

  const washed = useMemo(
    () => applySceneWash(colors, light, intensity),
    [colors, light, intensity],
  );
  const baseRoles = useMemo(() => defaultSceneRoles(colors), [colors]);
  const roles = useMemo<[number, number, number]>(() => {
    const n = colors.length;
    if (n <= 1) return [0, 0, 0];
    return [
      (baseRoles[0] + roleOffset) % n,
      (baseRoles[1] + roleOffset) % n,
      (baseRoles[2] + roleOffset) % n,
    ];
  }, [baseRoles, colors.length, roleOffset]);

  const domColor = washed[roles[0]] ?? washed[0];
  const secColor = washed[roles[1]] ?? washed[0];
  const accColor = washed[roles[2]] ?? washed[0];

  const onApply = () => {
    const source = { kind: 'scene' as const, light };
    applyStudio({
      colors: washed,
      base: washed[0],
      source,
    });
    haptic();
    toast(t('toast.studioApplied', { kind: studioLabel(source) }));
    onApplied?.();
  };

  return (
    <View style={styles.root}>
      <ScenePreview colors={washed} roles={roles} overlayLabel={t('studio.scene.overlay')} />

      <View style={styles.section}>
        <View style={styles.rowBetween}>
          <Overline>{t('studio.scene.proportion')}</Overline>
          <Pressable onPress={swapRoles}>
            <Text style={styles.hint}>{t('studio.scene.tapToSwap')}</Text>
          </Pressable>
        </View>

        <Pressable
          testID="scene-proportion-bar"
          accessibilityRole="button"
          accessibilityLabel={t('studio.scene.tapToSwap')}
          onPress={swapRoles}
          style={styles.propBar}
        >
          <View style={[styles.seg60, { backgroundColor: domColor }]}>
            <Text style={[type.labelTab, { color: inkOn(domColor) }]} numberOfLines={1}>
              {t('studio.scene.dominant')}
            </Text>
          </View>
          <View style={[styles.seg30, { backgroundColor: secColor }]}>
            <Text style={[type.labelTab, { color: inkOn(secColor) }]} numberOfLines={1}>
              {t('studio.scene.secondary')}
            </Text>
          </View>
          <View style={[styles.seg10, { backgroundColor: accColor }]}>
            <Text style={[styles.seg10Text, { color: inkOn(accColor) }]}>10%</Text>
          </View>
        </Pressable>

        <View style={styles.legend}>
          <RolePill color={domColor} label={t('studio.scene.roleCalm')} />
          <RolePill color={secColor} label={t('studio.scene.roleStructure')} />
          <RolePill color={accColor} label={t('studio.scene.roleFocus')} />
        </View>
      </View>

      <View style={styles.card}>
        <Overline>{t('studio.scene.lightTitle')}</Overline>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          {SCENE_LIGHTS.map((item) => {
            const active = item === light;
            return (
              <Pressable
                key={item}
                testID={`scene-light-${item}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => set({ light: item })}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text
                  style={[type.labelPill, { color: active ? tokens.textStrong : tokens.textMuted }]}
                >
                  {t(`studio.light.${item}`)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <StudioSlider
          testID="slider-scene-intensity"
          label={t('studio.intensity')}
          labelWidth={84}
          value={intensity}
          stops={[tokens.surfaceSegmentOn, LIGHT_STOP[light]]}
          onChange={(intensity) => set({ intensity })}
        />

        <View style={styles.compare}>
          <View style={styles.compareRow}>
            <Text style={styles.compareLabel}>{t('studio.scene.before')}</Text>
            <View style={styles.beforeStrip}>
              {colors.map((hex, i) => (
                <View key={`b-${i}`} style={[styles.flex1, { backgroundColor: hex }]} />
              ))}
            </View>
          </View>
          <View style={styles.compareRow}>
            <Text style={[styles.compareLabel, styles.compareStrong]}>
              {t('studio.scene.after')}
            </Text>
            <View style={styles.afterStrip}>
              {washed.map((hex, i) => (
                <View key={`a-${i}`} style={[styles.flex1, { backgroundColor: hex }]} />
              ))}
            </View>
          </View>
        </View>
      </View>

      <View style={styles.tipCard}>
        <Overline style={styles.tipTitle}>{t('studio.scene.tipTitle')}</Overline>
        <Text style={styles.tipBody}>
          {t('studio.scene.tipBody', { percent: Math.round(intensity * 100) })}
        </Text>
      </View>

      <Pressable
        testID="studio-apply-scene"
        accessibilityRole="button"
        onPress={onApply}
        style={({ pressed }) => [styles.applyBtn, pressed && styles.pressed]}
      >
        <Text style={styles.applyText}>{t('studio.scene.apply')}</Text>
      </Pressable>
    </View>
  );
}

function RolePill({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.pill}>
      <View style={[styles.pillDot, { backgroundColor: color }]} />
      <Text style={styles.pillText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: 14,
  },
  section: {
    gap: 8,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  hint: {
    ...type.caption,
    color: tokens.textMuted,
  },
  propBar: {
    height: 48,
    flexDirection: 'row',
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  seg60: {
    flex: 60,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  seg30: {
    flex: 30,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  seg10: {
    flex: 10,
    minWidth: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seg10Text: {
    ...type.monoTiny,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: tokens.surfaceRaised,
  },
  pillDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  pillText: {
    ...type.caption,
    color: tokens.textSecondary,
  },
  card: {
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: tokens.lineSubtle,
    backgroundColor: tokens.surfaceCard,
  },
  chipRow: {
    gap: 8,
  },
  chip: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    backgroundColor: tokens.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: tokens.surfaceSegmentOn,
  },
  compare: {
    gap: 8,
  },
  compareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  compareLabel: {
    ...type.monoTiny,
    width: 68,
    color: tokens.textMuted,
  },
  compareStrong: {
    color: tokens.textStrong,
  },
  beforeStrip: {
    flex: 1,
    height: 22,
    flexDirection: 'row',
    borderRadius: 6,
    overflow: 'hidden',
  },
  afterStrip: {
    flex: 1,
    height: 30,
    flexDirection: 'row',
    borderRadius: 8,
    overflow: 'hidden',
  },
  flex1: {
    flex: 1,
  },
  tipCard: {
    gap: 4,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: tokens.lineSubtle,
    backgroundColor: tokens.surfaceCard,
  },
  tipTitle: {
    color: tokens.accentFocus,
  },
  tipBody: {
    ...type.caption,
    lineHeight: 18,
    color: tokens.textSecondary,
  },
  applyBtn: {
    height: control.lg,
    borderRadius: radius.md,
    backgroundColor: tokens.buttonPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyText: {
    ...type.labelButton,
    color: tokens.textOnPrimary,
  },
  pressed: {
    opacity: 0.8,
  },
});
