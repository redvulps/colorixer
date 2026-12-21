import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { Overline, useToast } from '@/src/components/ui';
import { haptic } from '@/src/hooks/usePaletteActions';
import { t } from '@/src/i18n';
import { studioLabel, usePalette } from '@/src/state/palettes';
import { colors as tokens, control, radius, type } from '@/src/theme/tokens';
import { analyzeValues, balancePaletteValues } from '@/src/utils/studio';

interface ValuesPanelProps {
  onApplied?: () => void;
}

const PIN_SIZE = 18;

/** Grayscale OKLab value checker with collision detection and one-tap balanced adjustment */
export function ValuesPanel({ onApplied }: ValuesPanelProps) {
  const { colors, useStudio: applyStudio } = usePalette();
  const toast = useToast();
  const [rulerWidth, setRulerWidth] = useState(0);

  const analysis = useMemo(() => analyzeValues(colors), [colors]);
  const balanced = useMemo(() => balancePaletteValues(colors), [colors]);
  const balancedAnalysis = useMemo(() => analyzeValues(balanced), [balanced]);

  const onApply = () => {
    const source = { kind: 'values' as const };
    applyStudio({
      colors: balanced,
      base: balanced[0],
      source,
    });
    haptic();
    toast(t('toast.studioApplied', { kind: studioLabel(source) }));
    onApplied?.();
  };

  const clusterBox = useMemo(() => {
    if (!analysis.cluster || rulerWidth <= 0) return null;
    const minX = (analysis.cluster.minL / 100) * Math.max(rulerWidth - PIN_SIZE, 0);
    const maxX = (analysis.cluster.maxL / 100) * Math.max(rulerWidth - PIN_SIZE, 0) + PIN_SIZE;
    return { left: Math.max(0, minX - 4), width: Math.min(rulerWidth, maxX - minX + 8) };
  }, [analysis.cluster, rulerWidth]);

  const isGood = analysis.status === 'good';

  return (
    <View style={styles.root}>
      <View style={styles.section}>
        <Overline>{t('studio.values.current')}</Overline>
        <View style={styles.bar}>
          {analysis.points.map((pt) => {
            const ink = pt.lightness >= 60 ? '#111318' : '#FFFFFF';
            return (
              <View
                key={`${pt.hex}-${pt.index}`}
                style={[styles.cellNum, { backgroundColor: pt.hex }]}
              >
                <Text style={[styles.numText, { color: ink }]}>{pt.index + 1}</Text>
              </View>
            );
          })}
        </View>

        <Overline style={styles.labelGap}>{t('studio.values.grayscale')}</Overline>
        <View style={styles.bar}>
          {analysis.points.map((pt) => {
            const ink = pt.lightness >= 60 ? '#111318' : '#FFFFFF';
            return (
              <View
                key={`g-${pt.index}`}
                style={[styles.cellGray, { backgroundColor: pt.grayHex }]}
              >
                {pt.colliding && <View style={styles.alertLine} />}
                <Text style={[styles.grayText, { color: ink }]}>{`${pt.lightness}%`}</Text>
              </View>
            );
          })}
        </View>
      </View>

      <View style={styles.card}>
        <Overline>{t('studio.values.distribution')}</Overline>
        <View style={styles.rulerArea} onLayout={(e) => setRulerWidth(e.nativeEvent.layout.width)}>
          {rulerWidth > 0 && (
            <Svg width={rulerWidth} height={12}>
              <Defs>
                <LinearGradient id="values-ruler" x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0%" stopColor="#111111" />
                  <Stop offset="100%" stopColor="#F0F0F0" />
                </LinearGradient>
              </Defs>
              <Rect width={rulerWidth} height={12} rx={6} fill="url(#values-ruler)" />
            </Svg>
          )}
          {clusterBox && (
            <View
              pointerEvents="none"
              style={[styles.clusterBox, { left: clusterBox.left, width: clusterBox.width }]}
            />
          )}
          {rulerWidth > 0 &&
            analysis.points.map((pt, idx) => {
              const left = (pt.lightness / 100) * Math.max(rulerWidth - PIN_SIZE, 0);
              const stagger = pt.colliding ? (idx % 3) * 10 - 10 : 0;
              return (
                <View
                  key={`pin-${pt.index}`}
                  style={[
                    styles.pin,
                    {
                      left,
                      top: (52 - PIN_SIZE) / 2 + stagger,
                      backgroundColor: pt.hex,
                    },
                  ]}
                />
              );
            })}
        </View>
        <View style={styles.zones}>
          <Text style={styles.zoneText}>{t('studio.values.dark')}</Text>
          <Text style={styles.zoneText}>{t('studio.values.mid')}</Text>
          <Text style={styles.zoneText}>{t('studio.values.light')}</Text>
        </View>
      </View>

      <View testID="values-diagnostic" style={styles.diagCard}>
        <View style={styles.diagHeader}>
          <View
            style={[
              styles.diagDot,
              { backgroundColor: isGood ? tokens.accentFocus : tokens.danger },
            ]}
          />
          <Text style={styles.diagTitle}>
            {isGood
              ? t('studio.values.diagGoodTitle', { gap: analysis.minGap })
              : t('studio.values.diagCrowdTitle', {
                  count: analysis.cluster?.indices.length ?? 2,
                  min: analysis.cluster?.minL ?? 0,
                  max: analysis.cluster?.maxL ?? 0,
                })}
          </Text>
        </View>
        <Text style={styles.diagBody}>
          {isGood ? t('studio.values.diagGoodBody') : t('studio.values.diagCrowdBody')}
        </Text>
      </View>

      <View style={[styles.card, styles.suggestCard]}>
        <View style={styles.rowBetween}>
          <Overline style={styles.suggestTitle}>{t('studio.values.suggestion')}</Overline>
          <View style={styles.goodBadge}>
            <Text style={styles.goodBadgeText}>{t('studio.values.goodReading')}</Text>
          </View>
        </View>
        <View style={styles.suggestColors}>
          {balanced.map((hex, i) => (
            <View key={`bc-${i}`} style={[styles.flex1, { backgroundColor: hex }]} />
          ))}
        </View>
        <View style={styles.suggestGrays}>
          {balancedAnalysis.points.map((pt) => {
            const ink = pt.lightness >= 60 ? '#111318' : '#FFFFFF';
            return (
              <View
                key={`bg-${pt.index}`}
                style={[styles.cellCenter, { backgroundColor: pt.grayHex }]}
              >
                <Text style={[styles.grayText, { color: ink }]}>{`${pt.lightness}%`}</Text>
              </View>
            );
          })}
        </View>
      </View>

      <Pressable
        testID="studio-apply-values"
        accessibilityRole="button"
        onPress={onApply}
        style={({ pressed }) => [styles.applyBtn, pressed && styles.pressed]}
      >
        <Text style={styles.applyText}>{t('studio.values.apply')}</Text>
      </Pressable>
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
  labelGap: {
    marginTop: 4,
  },
  bar: {
    height: 48,
    flexDirection: 'row',
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  cellNum: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: 6,
  },
  numText: {
    ...type.monoTiny,
  },
  cellGray: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertLine: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
    backgroundColor: tokens.danger,
  },
  grayText: {
    ...type.monoTiny,
  },
  card: {
    gap: 10,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: tokens.lineSubtle,
    backgroundColor: tokens.surfaceCard,
  },
  rulerArea: {
    height: 52,
    justifyContent: 'center',
  },
  clusterBox: {
    position: 'absolute',
    top: 4,
    height: 44,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: tokens.danger,
    backgroundColor: 'rgba(242, 139, 127, 0.14)',
  },
  pin: {
    position: 'absolute',
    width: PIN_SIZE,
    height: PIN_SIZE,
    borderRadius: PIN_SIZE / 2,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  zones: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  zoneText: {
    ...type.monoTiny,
    color: tokens.textMuted,
  },
  diagCard: {
    gap: 6,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
    backgroundColor: tokens.surfaceRaised,
  },
  diagHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  diagDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  diagTitle: {
    ...type.labelPill,
    color: tokens.textStrong,
    flex: 1,
  },
  diagBody: {
    ...type.caption,
    lineHeight: 18,
    color: tokens.textSecondary,
  },
  suggestCard: {
    borderColor: tokens.lineCurrent,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  suggestTitle: {
    color: tokens.accentFocus,
  },
  goodBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: tokens.surfaceSegmentOn,
  },
  goodBadgeText: {
    ...type.monoTiny,
    color: tokens.textStrong,
  },
  suggestColors: {
    height: 44,
    flexDirection: 'row',
    borderRadius: 10,
    overflow: 'hidden',
  },
  suggestGrays: {
    height: 28,
    flexDirection: 'row',
    borderRadius: 8,
    overflow: 'hidden',
  },
  flex1: {
    flex: 1,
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
