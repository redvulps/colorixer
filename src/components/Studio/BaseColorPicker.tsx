import * as Clipboard from 'expo-clipboard';
import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ShadingSphere } from './ShadingSphere';

import { ChannelSlider } from '@/src/components/ChannelSlider';
import { ColorWheel } from '@/src/components/ColorWheel';
import { ChevronDownIcon, CloseIcon, PasteIcon } from '@/src/components/icons';
import { LogoMark, Overline, useToast } from '@/src/components/ui';
import { haptic } from '@/src/hooks/usePaletteActions';
import { useTopInset } from '@/src/hooks/useTopInset';
import { t } from '@/src/i18n';
import { colors as tokens, fonts, radius, type } from '@/src/theme/tokens';
import { hexToHsv, type Hsv, hsvToHex, parseColorInput } from '@/src/utils/color';
import { type ShadingPreset, shadingStepLabel, type ShadingTone } from '@/src/utils/studio';

const RAINBOW = ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ff0000'];

/** Picks up to 5 representative unique swatches from the active palette (includes base on 9-tone ramps) */
export function pickPaletteSwatches(colors: string[]): string[] {
  const candidates =
    colors.length <= 5
      ? colors
      : Array.from({ length: 5 }, (_, i) => colors[Math.round((i * (colors.length - 1)) / 4)]);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const hex of candidates) {
    const norm = hex.toLowerCase();
    if (!seen.has(norm)) {
      seen.add(norm);
      result.push(norm);
    }
  }
  return result;
}

function sameHex(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

interface HexPasteInputProps {
  value: string;
  onChangeHex: (hex: string) => void;
  compact?: boolean;
  light?: boolean;
}

/** Editable HEX input pill with inline clipboard Paste button */
export function HexPasteInput({
  value,
  onChangeHex,
  compact = false,
  light = false,
}: HexPasteInputProps) {
  const toast = useToast();
  const [draft, setDraft] = useState<string | null>(null);

  const onChangeText = (text: string) => {
    const trimmed = text.trim();
    const isFullHex = /^#?[0-9a-fA-F]{6}$/.test(trimmed);
    const isFuncColor = /^(?:rgba?|hsla?)\(.+\)$/i.test(trimmed);
    const parsed = isFullHex || isFuncColor ? parseColorInput(trimmed) : null;

    if (parsed) {
      onChangeHex(parsed);
      setDraft(trimmed.length > 7 ? parsed : text);
      return;
    }
    setDraft(text);
  };

  const commit = () => {
    if (draft === null) return;
    const parsed = parseColorInput(draft);
    if (parsed) onChangeHex(parsed);
    setDraft(null);
  };

  const onPaste = async () => {
    try {
      const clip = await Clipboard.getStringAsync();
      const parsed = parseColorInput(clip);
      if (!parsed) {
        toast(t('studio.basePicker.pasteInvalid'));
        return;
      }
      setDraft(null);
      onChangeHex(parsed);
      haptic();
      if (!light) toast(t('studio.basePicker.pasted', { hex: parsed }));
    } catch {
      toast(t('studio.basePicker.pasteInvalid'));
    }
  };

  return (
    <View style={[styles.hexPill, compact && styles.hexPillCompact]}>
      <View style={[styles.hexDot, { backgroundColor: value }]} />
      <TextInput
        testID={light ? 'studio-light-hex' : 'studio-hex-input'}
        style={[styles.hexInput, compact && styles.hexInputCompact]}
        value={draft ?? value}
        onFocus={() => setDraft(value)}
        onChangeText={onChangeText}
        onSubmitEditing={commit}
        onBlur={commit}
        autoCapitalize="none"
        autoCorrect={false}
        selectTextOnFocus
        maxLength={40}
        returnKeyType="done"
        accessibilityLabel={t(light ? 'studio.lightColor' : 'studio.basePicker.hexInput')}
      />
      <View style={[styles.hexDivider, compact && styles.hexDividerCompact]} />
      <Pressable
        testID={light ? 'studio-light-paste' : 'studio-hex-paste'}
        accessibilityRole="button"
        accessibilityLabel={t('studio.basePicker.pasteLabel')}
        onPress={() => void onPaste()}
        style={({ pressed }) => [
          styles.pasteBtn,
          compact && styles.pasteBtnCompact,
          pressed && styles.pressed,
        ]}
      >
        <PasteIcon size={compact ? 12 : 13} color={tokens.accentFocus} />
        <Text style={[styles.pasteLabel, compact && styles.pasteLabelCompact]}>
          {t('studio.basePicker.paste')}
        </Text>
      </Pressable>
    </View>
  );
}

interface BaseColorStripProps {
  activeHex: string;
  paletteSwatches: string[];
  onSelectHex: (hex: string) => void;
  onOpenPicker: () => void;
}

/** Compact base-color strip for phones: hex trigger, quick palette dots, and wheel trigger */
export function BaseColorStrip({
  activeHex,
  paletteSwatches,
  onSelectHex,
  onOpenPicker,
}: BaseColorStripProps) {
  return (
    <View style={styles.strip}>
      <Pressable
        testID="studio-base-trigger"
        accessibilityRole="button"
        accessibilityLabel={t('studio.basePicker.openLabel')}
        onPress={onOpenPicker}
        style={({ pressed }) => [styles.stripTrigger, pressed && styles.pressed]}
      >
        <View style={[styles.stripSwatch, { backgroundColor: activeHex }]} />
        <Text style={styles.stripHex}>{activeHex}</Text>
        <ChevronDownIcon size={14} color={tokens.textMuted} />
      </Pressable>

      <View style={styles.stripRight}>
        <View style={styles.quickDots}>
          {paletteSwatches.map((hex, i) => {
            const active = sameHex(hex, activeHex);
            return (
              <Pressable
                key={`${hex}-${i}`}
                testID={`studio-quick-dot-${i}`}
                accessibilityRole="button"
                accessibilityLabel={hex}
                accessibilityState={{ selected: active }}
                onPress={() => onSelectHex(hex)}
                hitSlop={4}
                style={[
                  styles.quickDot,
                  { backgroundColor: hex },
                  active ? styles.quickDotActive : styles.quickDotInactive,
                ]}
              />
            );
          })}
        </View>
        <View style={styles.stripDivider} />
        <Pressable
          testID="studio-wheel-trigger"
          accessibilityRole="button"
          accessibilityLabel={t('studio.basePicker.openLabel')}
          onPress={onOpenPicker}
          style={({ pressed }) => [styles.wheelTrigger, pressed && styles.pressed]}
        >
          <LogoMark size={20} />
        </Pressable>
      </View>
    </View>
  );
}

interface BasePickerControlsProps {
  hsv: Hsv;
  activeHex: string;
  paletteSwatches?: string[];
  wheelSize: number;
  pillHeight?: number;
  landscape?: boolean;
  light?: boolean;
  wheelBoxStyle?: StyleProp<ViewStyle>;
  onChangeHsv: (hsv: Hsv) => void;
  onSelectHex: (hex: string) => void;
}

/** Palette swatches, RYB color wheel, and stacked H/S/V sliders below the wheel */
export function BasePickerControls({
  hsv,
  activeHex,
  paletteSwatches,
  wheelSize,
  pillHeight,
  landscape,
  light,
  wheelBoxStyle,
  onChangeHsv,
  onSelectHex,
}: BasePickerControlsProps) {
  const [h, s, v] = hsv;
  const prefix = light ? 'studio-light' : 'studio-base';
  const [wheelHeight, setWheelHeight] = useState(144);

  return (
    <View style={styles.controlsRoot}>
      {!landscape && paletteSwatches && (
        <View style={styles.paletteSection}>
          <Overline>{t('studio.basePicker.fromPalette')}</Overline>
          <View style={styles.pillRow}>
            {paletteSwatches.map((hex, i) => {
              const active = sameHex(hex, activeHex);
              return (
                <Pressable
                  key={`${hex}-${i}`}
                  testID={`studio-palette-swatch-${i}`}
                  accessibilityRole="button"
                  accessibilityLabel={hex}
                  accessibilityState={{ selected: active }}
                  onPress={() => onSelectHex(hex)}
                  style={[
                    styles.palettePill,
                    { height: pillHeight, backgroundColor: hex },
                    active ? styles.palettePillActive : styles.palettePillInactive,
                  ]}
                />
              );
            })}
          </View>
        </View>
      )}

      <View
        testID={light ? undefined : 'studio-wheel-box'}
        style={[styles.wheelBox, wheelBoxStyle]}
        onLayout={landscape ? (e) => setWheelHeight(e.nativeEvent.layout.height) : undefined}
      >
        <ColorWheel
          testID={`${prefix}-wheel`}
          size={landscape ? Math.min(wheelSize, wheelHeight) : wheelSize}
          hsv={hsv}
          colors={[activeHex]}
          showSpokes={false}
          onChange={(hue, sat) => onChangeHsv([hue, sat, v])}
        />
      </View>

      <View style={styles.sliderStack}>
        <ChannelSlider
          compact
          idPrefix={prefix}
          testIDPrefix={`${prefix}-`}
          channel="h"
          value={h}
          stops={RAINBOW}
          onChange={(hue) => onChangeHsv([hue, s, v])}
        />
        <ChannelSlider
          compact
          idPrefix={prefix}
          testIDPrefix={`${prefix}-`}
          channel="s"
          value={s}
          stops={[hsvToHex([h, 0, v]), hsvToHex([h, 1, v])]}
          onChange={(sat) => onChangeHsv([h, sat, v])}
        />
        <ChannelSlider
          compact
          idPrefix={prefix}
          testIDPrefix={`${prefix}-`}
          channel="v"
          value={v}
          stops={['#000000', hsvToHex([h, s, 1])]}
          onChange={(val) => onChangeHsv([h, s, val])}
        />
      </View>
    </View>
  );
}

export function LightPickerModal({
  hsv,
  onChange,
  onClose,
  onApply,
}: {
  hsv: Hsv;
  onChange: (color: Hsv) => void;
  onClose: () => void;
  onApply: () => void;
}) {
  const { height } = useWindowDimensions();
  const value = hsvToHex(hsv);
  const selectHex = (hex: string) => onChange(hexToHsv(hex));
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.lightBackdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel={t('common.close')}
        />
        <View style={styles.lightDialog} accessibilityViewIsModal testID="studio-light-dialog">
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.sheetScroll}
          >
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{t('studio.lightColor')}</Text>
              <View style={styles.sheetHeaderRight}>
                <HexPasteInput light value={value} onChangeHex={selectHex} />
                <Pressable
                  testID="studio-light-close"
                  accessibilityRole="button"
                  accessibilityLabel={t('common.close')}
                  style={styles.closeBtn}
                  onPress={onClose}
                >
                  <CloseIcon size={20} color={tokens.textSecondary} />
                </Pressable>
              </View>
            </View>
            <BasePickerControls
              light
              hsv={hsv}
              activeHex={value}
              wheelSize={Math.min(230, Math.max(132, height - 340))}
              onChangeHsv={onChange}
              onSelectHex={selectHex}
            />
            <Pressable
              testID="studio-light-apply"
              style={styles.doneBtn}
              accessibilityRole="button"
              onPress={onApply}
            >
              <Text style={styles.doneText}>{t('studio.applyLight')}</Text>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

interface BasePickerModalProps {
  visible: boolean;
  onClose: () => void;
  hsv: Hsv;
  activeHex: string;
  paletteSwatches: string[];
  tones: ShadingTone[];
  preset: ShadingPreset;
  bw: boolean;
  onChangeHsv: (hsv: Hsv) => void;
  onSelectHex: (hex: string) => void;
}

/** Full-screen mobile live picker keeping the 3D sphere and 9-tone ramp visible above the sheet */
export function BasePickerModal({
  visible,
  onClose,
  hsv,
  activeHex,
  paletteSwatches,
  tones,
  preset,
  bw,
  onChangeHsv,
  onSelectHex,
}: BasePickerModalProps) {
  const { height } = useWindowDimensions();
  const topInset = useTopInset();
  const insets = useSafeAreaInsets();

  const stageHeight = Math.min(156, Math.max(120, Math.round(height * 0.17)));
  const sphereSize = Math.min(112, Math.max(88, Math.round(height * 0.12)));
  const wheelSize = Math.min(164, Math.max(132, Math.round(height * 0.18)));

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <KeyboardAvoidingView
        style={styles.modalRoot}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        accessibilityViewIsModal
      >
        <View
          testID="studio-live-preview"
          style={[styles.livePreview, { paddingTop: topInset + 4 }]}
        >
          <View style={styles.liveHeader}>
            <Overline style={styles.accentText}>{t('studio.basePicker.liveHeader')}</Overline>
            <Text style={styles.liveMeta}>
              {t('studio.basePicker.liveMeta', { preset: t(`studio.preset.${preset}`) })}
            </Text>
          </View>

          <View style={[styles.liveStage, { height: stageHeight }]}>
            <View style={styles.liveStageTop}>
              <View style={styles.liveBasePill}>
                <View
                  style={[
                    styles.liveBaseDot,
                    { backgroundColor: bw ? tones[4].grayHex : tones[4].hex },
                  ]}
                />
                <Text style={styles.liveBaseText}>
                  {t('studio.baseLabel', { hex: tones[4].hex })}
                </Text>
              </View>
              <Text style={styles.liveHint}>{t('studio.basePicker.liveHint')}</Text>
            </View>
            <View style={styles.liveSphereWrap}>
              <ShadingSphere tones={tones} bw={bw} size={sphereSize} />
            </View>
          </View>

          <View style={styles.liveRampBlock}>
            <View style={styles.liveRampBar}>
              {tones.map((tone) => {
                const isBase = tone.step === 0;
                return (
                  <View
                    key={tone.step}
                    style={[styles.liveRampCell, { backgroundColor: bw ? tone.grayHex : tone.hex }]}
                  >
                    {isBase && <View style={styles.liveRampMarker} />}
                  </View>
                );
              })}
            </View>
            <View style={styles.liveStepRow}>
              {tones.map((tone) => {
                const isBase = tone.step === 0;
                return (
                  <Text
                    key={tone.step}
                    style={[styles.liveStepLabel, isBase && styles.liveStepBase]}
                    numberOfLines={1}
                  >
                    {isBase ? t('studio.base') : shadingStepLabel(tone.step)}
                  </Text>
                );
              })}
            </View>
          </View>
        </View>

        <View
          testID="studio-base-sheet"
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]}
        >
          <View style={styles.grabber} />
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.sheetScroll}
          >
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{t('studio.basePicker.title')}</Text>
              <View style={styles.sheetHeaderRight}>
                <HexPasteInput value={activeHex} onChangeHex={onSelectHex} />
                <Pressable
                  testID="studio-base-close"
                  accessibilityRole="button"
                  accessibilityLabel={t('common.close')}
                  onPress={onClose}
                  style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
                >
                  <CloseIcon size={20} color={tokens.textSecondary} />
                </Pressable>
              </View>
            </View>

            <BasePickerControls
              hsv={hsv}
              activeHex={activeHex}
              paletteSwatches={paletteSwatches}
              wheelSize={wheelSize}
              pillHeight={32}
              onChangeHsv={onChangeHsv}
              onSelectHex={onSelectHex}
            />
          </ScrollView>

          <Pressable
            testID="studio-base-done"
            accessibilityRole="button"
            onPress={onClose}
            style={({ pressed }) => [styles.doneBtn, pressed && styles.pressed]}
          >
            <Text style={styles.doneText}>{t('studio.basePicker.done')}</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  hexPill: {
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 8,
    paddingRight: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
    backgroundColor: tokens.surfaceField,
  },
  hexPillCompact: {
    height: 30,
  },
  hexDot: {
    width: 14,
    height: 14,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  hexInput: {
    ...type.monoValue,
    width: 68,
    paddingHorizontal: 0,
    paddingVertical: 0,
    includeFontPadding: false,
    color: tokens.textPrimary,
  },
  hexInputCompact: {
    ...type.monoSmall,
    width: 62,
  },
  hexDivider: {
    width: 1,
    height: 16,
    backgroundColor: tokens.lineDefault,
  },
  hexDividerCompact: {
    height: 14,
  },
  pasteBtn: {
    height: 26,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
    borderRadius: 4,
    backgroundColor: '#242934',
  },
  pasteBtnCompact: {
    height: 22,
  },
  pasteLabel: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    lineHeight: 16,
    color: tokens.accentFocus,
  },
  pasteLabelCompact: {
    fontSize: 11,
    lineHeight: 14,
  },
  strip: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: tokens.lineCurrent,
    backgroundColor: tokens.surfaceCard,
  },
  stripTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
    paddingRight: 4,
  },
  stripSwatch: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  stripHex: {
    ...type.monoSmall,
    color: tokens.textPrimary,
  },
  stripRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  quickDots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  quickDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
  },
  quickDotActive: {
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  quickDotInactive: {
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  stripDivider: {
    width: 1,
    height: 20,
    backgroundColor: tokens.lineDefault,
  },
  wheelTrigger: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
    backgroundColor: tokens.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlsRoot: {
    flexGrow: 1,
    gap: 12,
  },
  paletteSection: {
    gap: 6,
  },
  pillRow: {
    flexDirection: 'row',
    gap: 8,
  },
  palettePill: {
    flex: 1,
    borderRadius: 8,
  },
  palettePillActive: {
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  palettePillInactive: {
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  wheelBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  sliderStack: {
    gap: 8,
  },
  lightBackdrop: {
    flex: 1,
    backgroundColor: tokens.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  lightDialog: {
    width: 420,
    maxWidth: '100%',
    maxHeight: '100%',
    backgroundColor: tokens.surfaceRaised,
    borderRadius: radius.xl,
    borderColor: tokens.lineDefault,
    borderWidth: 1,
    padding: 16,
  },
  modalRoot: {
    flex: 1,
    backgroundColor: tokens.bgApp,
  },
  livePreview: {
    paddingHorizontal: 16,
    gap: 8,
  },
  liveHeader: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  accentText: {
    color: tokens.accentFocus,
  },
  liveMeta: {
    ...type.caption,
    color: tokens.textMuted,
  },
  liveStage: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: tokens.lineSubtle,
    backgroundColor: tokens.bgCanvas,
    padding: 10,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  liveStageTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  liveBasePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: tokens.lineSubtle,
    backgroundColor: tokens.surfacePanel,
  },
  liveBaseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  liveBaseText: {
    ...type.monoTiny,
    color: tokens.textPrimary,
  },
  liveHint: {
    ...type.caption,
    color: tokens.textMuted,
  },
  liveSphereWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  liveRampBlock: {
    gap: 6,
  },
  liveRampBar: {
    height: 44,
    flexDirection: 'row',
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  liveRampCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveRampMarker: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: tokens.bgApp,
  },
  liveStepRow: {
    flexDirection: 'row',
  },
  liveStepLabel: {
    ...type.monoTiny,
    flex: 1,
    textAlign: 'center',
    color: tokens.textMuted,
  },
  liveStepBase: {
    fontFamily: fonts.semibold,
    color: tokens.textStrong,
  },
  sheet: {
    flex: 1,
    marginTop: 10,
    backgroundColor: tokens.surfaceRaised,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: 1,
    borderColor: tokens.lineDefault,
    paddingTop: 10,
    paddingHorizontal: 16,
    gap: 8,
  },
  grabber: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: tokens.grabber,
    alignSelf: 'center',
  },
  sheetScroll: {
    gap: 12,
    paddingTop: 4,
    paddingBottom: 8,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sheetTitle: {
    ...type.titleSheet,
    color: tokens.textStrong,
  },
  sheetHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBtn: {
    height: 48,
    borderRadius: radius.md,
    backgroundColor: tokens.buttonPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneText: {
    ...type.labelButton,
    color: tokens.textOnPrimary,
  },
  pressed: {
    opacity: 0.8,
  },
});
