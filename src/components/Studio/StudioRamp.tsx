import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CopyIcon } from '@/src/components/icons';
import { useCopy } from '@/src/hooks/usePaletteActions';
import { t } from '@/src/i18n';
import { radius, shadows, colors as tokens, type } from '@/src/theme/tokens';
import { type ShadingTone, shadingStepLabel } from '@/src/utils/studio';
import type { Box } from '@/src/utils/studioLayout';

export const rampHeight = (bw: boolean) => (bw ? 102 : 66);

const INSPECT = 311;

function toneName(step: number): string {
  if (step === 0) return t('studio.base');
  return step > 0
    ? t('studio.toneLight', { step })
    : t('studio.toneShadow', { step: Math.abs(step) });
}

interface StudioRampProps {
  tones: ShadingTone[];
  bw: boolean;
  box: Box;
  selected: number | null;
  onSelect: (index: number | null) => void;
}

/** The 9 tones over the stage. Tapping one opens a card with its color. */
export function StudioRamp({ tones, bw, box, selected, onSelect }: StudioRampProps) {
  const copy = useCopy();
  const tone = selected === null ? null : tones[selected];
  const minStep = Math.min(
    ...tones.slice(1).map((next, i) => Math.abs(tones[i].lightness - next.lightness)),
  );
  const inspect = Math.min(INSPECT, box.width);
  const center = ((selected ?? 0) + 0.5) * (box.width / 9);
  const inspectX = Math.max(0, Math.min(center - inspect / 2, box.width - inspect));

  return (
    <>
      <View
        testID="studio-ramp"
        style={[
          styles.card,
          { left: box.x, top: box.y, width: box.width, height: rampHeight(bw) },
          tone && styles.cardSelected,
        ]}
      >
        <View style={[styles.strip, { height: bw ? 24 : 36 }]}>
          {tones.map(({ step, hex }, i) => (
            <Pressable
              key={step}
              testID={`shading-swatch-${i}`}
              accessibilityRole="button"
              accessibilityLabel={`${toneName(step)} ${hex}`}
              accessibilityState={{ selected: i === selected }}
              hitSlop={{ top: 6, bottom: bw ? 40 : 20 }}
              onPress={() => onSelect(i === selected ? null : i)}
              onLongPress={() => void copy(hex)}
              style={[
                styles.tone,
                { backgroundColor: hex },
                i === 0 && styles.first,
                i === 8 && styles.last,
              ]}
            >
              {step === 0 && !bw && <View style={styles.baseDot} />}
              {i === selected && <View style={styles.selected} />}
            </Pressable>
          ))}
        </View>
        {bw && (
          <View pointerEvents="none" style={[styles.strip, styles.values]}>
            {tones.map(({ step, grayHex }, i) => (
              <View
                key={step}
                style={[
                  styles.tone,
                  { backgroundColor: grayHex },
                  i === 0 && styles.first,
                  i === 8 && styles.last,
                ]}
              />
            ))}
          </View>
        )}
        <View pointerEvents="none" style={styles.steps}>
          {tones.map(({ step, lightness }) => (
            <Text key={step} numberOfLines={1} style={[styles.step, step === 0 && styles.stepBase]}>
              {bw ? `${lightness}%` : step === 0 ? t('studio.base') : shadingStepLabel(step)}
            </Text>
          ))}
        </View>
        {bw && (
          <Text style={styles.minStep} numberOfLines={1}>
            {t('studio.minStepBadge', { gap: minStep })}
          </Text>
        )}
      </View>

      {tone && (
        <View
          testID="shading-inspect"
          style={[
            styles.inspect,
            { left: box.x + inspectX, top: box.y + rampHeight(bw) + 10, width: inspect },
          ]}
        >
          <View style={[styles.inspectSwatch, { backgroundColor: tone.hex }]} />
          <Text style={styles.inspectName}>{toneName(tone.step)}</Text>
          <Text style={styles.inspectHex}>{tone.hex}</Text>
          <Text style={styles.inspectL}>{`L ${tone.lightness}%`}</Text>
          <Pressable
            testID="shading-copy-selected"
            accessibilityRole="button"
            accessibilityLabel={t('copy.color', { color: tone.hex })}
            onPress={() => void copy(tone.hex)}
            style={({ pressed }) => [styles.copy, pressed && styles.pressed]}
          >
            <CopyIcon size={14} color={tokens.accentFocus} />
            <Text style={styles.copyText}>{t('studio.copy')}</Text>
          </Pressable>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    padding: 5,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
    backgroundColor: tokens.surfaceRaised,
  },
  cardSelected: {
    zIndex: 1,
  },
  strip: {
    flexDirection: 'row',
  },
  values: {
    height: 24,
    marginTop: 2,
  },
  tone: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  first: {
    borderTopLeftRadius: 8,
    borderBottomLeftRadius: 8,
  },
  last: {
    borderTopRightRadius: 8,
    borderBottomRightRadius: 8,
  },
  baseDot: {
    width: 13,
    height: 13,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#111318',
    backgroundColor: '#FFFFFF',
  },
  selected: {
    ...StyleSheet.absoluteFill,
    margin: -1,
    borderRadius: 3,
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
  steps: {
    flexDirection: 'row',
    marginTop: 3,
  },
  step: {
    ...type.monoTiny,
    lineHeight: 16,
    flex: 1,
    textAlign: 'center',
    color: tokens.textMuted,
  },
  stepBase: {
    ...type.labelTab,
    color: tokens.textStrong,
  },
  minStep: {
    ...type.caption,
    marginTop: 3,
    textAlign: 'center',
    color: tokens.accentFocus,
  },
  inspect: {
    position: 'absolute',
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
    backgroundColor: tokens.surfaceRaised,
    ...shadows.menu,
  },
  inspectSwatch: {
    width: 20,
    height: 20,
    borderRadius: radius.xs,
  },
  inspectName: {
    ...type.labelPill,
    color: tokens.textStrong,
  },
  inspectHex: {
    ...type.monoValue,
    color: tokens.textPrimary,
  },
  inspectL: {
    ...type.monoTiny,
    flex: 1,
    color: tokens.textMuted,
  },
  copy: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  copyText: {
    ...type.labelTab,
    color: tokens.accentFocus,
  },
  pressed: {
    opacity: 0.75,
  },
});
