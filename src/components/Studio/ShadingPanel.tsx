import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import {
  BaseColorStrip,
  BasePickerControls,
  BasePickerModal,
  HexPasteInput,
  LightPickerModal,
  pickPaletteSwatches,
} from './BaseColorPicker';
import { ShadingSphere } from './ShadingSphere';

import { ChevronDownIcon, CopyIcon, FileIcon } from '@/src/components/icons';
import { StudioSlider } from '@/src/components/StudioSlider';
import {
  type MenuPoint,
  pointFromEvent,
  PopoverMenu,
  BottomSheet,
  Overline,
  SheetAction,
  useToast,
} from '@/src/components/ui';
import {
  EXPORT_FORMATS,
  exportPalette,
  haptic,
  unsavedName,
  useCopy,
} from '@/src/hooks/usePaletteActions';
import { t } from '@/src/i18n';
import { studioLabel, usePalette } from '@/src/state/palettes';
import { colors as tokens, control, fonts, radius, type } from '@/src/theme/tokens';
import { hexToHsv, type Hsv, hsvToHex } from '@/src/utils/color';
import {
  generateMuddyRamp,
  generateShadingRamp,
  LIGHT_COLORS,
  SHADING_PRESETS,
  type ShadingPreset,
  shadingStepLabel,
} from '@/src/utils/studio';

interface ShadingPanelProps {
  landscape: boolean;
  bw?: boolean;
  onChangeBw?: (bw: boolean) => void;
  isWide: boolean;
  onApplied?: () => void;
}

const DEFAULT_SELECTED_INDEX = 6; // Sombra -2

/** 9-tone painter's shading generator (4 highlights · Base · 4 shadows) with B&W value inspection */
export function ShadingPanel({
  landscape,
  bw: controlledBw,
  onChangeBw,
  isWide,
  onApplied,
}: ShadingPanelProps) {
  const { colors, base, studioBase, setStudioBase, useStudio: applyStudio } = usePalette();
  const { width, height } = useWindowDimensions();
  const copy = useCopy();
  const toast = useToast();

  const [preset, setPreset] = useState<ShadingPreset>('warm');
  const [menu, setMenu] = useState<MenuPoint | null>(null);
  const [customLight, setCustomLight] = useState<string | null>(null);
  const [draft, setDraft] = useState<Hsv | null>(null);
  const [ambient, setAmbient] = useState(0.3);
  const [lightSize, setLightSize] = useState(0.65);
  const light = draft ? hsvToHex(draft) : (customLight ?? LIGHT_COLORS[preset]);
  const selectedPreset = customLight ? 'custom' : preset;
  const source = { kind: 'shading', preset: selectedPreset } as const;
  const selectPreset = (choice: ShadingPreset | 'custom') => {
    setMenu(null);
    if (choice === 'custom') setCustomLight(light);
    else {
      setPreset(choice);
      setCustomLight(null);
    }
  };
  const [localBw, setLocalBw] = useState(false);
  const [hueShift, setHueShift] = useState(0.65);
  const [contrast, setContrast] = useState(0.7);
  const [selectedIdx, setSelectedIdx] = useState(DEFAULT_SELECTED_INDEX);
  const [exportOpen, setExportOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [rulerWidth, setRulerWidth] = useState(0);

  const bw = controlledBw ?? localBw;
  const setBw = onChangeBw ?? setLocalBw;

  const activeBase = studioBase ?? base;
  const [localHsv, setLocalHsv] = useState<Hsv>(() => hexToHsv(activeBase));
  const lastEmittedHex = useRef(activeBase.toLowerCase());

  useEffect(() => {
    const norm = activeBase.toLowerCase();
    if (norm !== lastEmittedHex.current) {
      lastEmittedHex.current = norm;
      setLocalHsv(hexToHsv(norm));
    }
  }, [activeBase]);

  const handleChangeHsv = (nextHsv: Hsv) => {
    setLocalHsv(nextHsv);
    const hex = hsvToHex(nextHsv).toLowerCase();
    lastEmittedHex.current = hex;
    setStudioBase(hex);
  };

  const handleSelectHex = (hex: string) => {
    const norm = hex.toLowerCase();
    lastEmittedHex.current = norm;
    setLocalHsv(hexToHsv(norm));
    setStudioBase(norm);
  };

  const paletteSwatches = useMemo(() => pickPaletteSwatches(colors), [colors]);
  const tones = useMemo(
    () =>
      generateShadingRamp(activeBase, preset, hueShift, contrast, {
        light,
        ambient,
        size: lightSize,
      }),
    [activeBase, preset, hueShift, contrast, light, ambient, lightSize],
  );
  const muddy = useMemo(() => generateMuddyRamp(activeBase, contrast), [activeBase, contrast]);
  const selected = tones[selectedIdx] ?? tones[4];
  const minStep = useMemo(() => {
    let min = 100;
    for (let i = 1; i < tones.length; i++) {
      min = Math.min(min, Math.abs(tones[i - 1].lightness - tones[i].lightness));
    }
    return min;
  }, [tones]);

  const roleName = (step: number) => {
    if (step === 0) return t('studio.base');
    return step > 0
      ? t('studio.toneLight', { step })
      : t('studio.toneShadow', { step: Math.abs(step) });
  };

  const onUseRamp = () => {
    applyStudio({
      colors: tones.map((tone) => tone.hex),
      base: activeBase,
      source,
    });
    haptic();
    toast(t('toast.studioApplied', { kind: studioLabel(source) }));
    onApplied?.();
  };

  const [previewHeight, setPreviewHeight] = useState(110);
  const compact = landscape && height < 720;
  const wheelSize = width >= 880 ? 276 : 248;
  const leftColWidth = width >= 880 ? 360 : 340;
  const sphereSize = landscape
    ? Math.max(60, Math.min(192, previewHeight - 16, (width - leftColWidth - 90) * 0.31))
    : isWide
      ? 164
      : 128;

  const modeToggle = (
    <View style={styles.modeToggle}>
      <Pressable
        testID="shading-mode-color"
        accessibilityRole="tab"
        accessibilityState={{ selected: !bw }}
        onPress={() => setBw(false)}
        style={[styles.modeBtn, !bw && styles.modeBtnActive]}
      >
        <Text style={[type.labelTab, { color: !bw ? tokens.textStrong : tokens.textMuted }]}>
          {t('studio.modeColor')}
        </Text>
      </Pressable>
      <Pressable
        testID="shading-mode-bw"
        accessibilityRole="tab"
        accessibilityState={{ selected: bw }}
        onPress={() => setBw(true)}
        style={[styles.modeBtn, bw && styles.modeBtnActive]}
      >
        <Text style={[type.labelTab, { color: bw ? tokens.textStrong : tokens.textMuted }]}>
          {t('studio.modeBw')}
        </Text>
      </Pressable>
    </View>
  );

  const lightMenu = (
    <View style={styles.lightMenu}>
      {customLight && (
        <Pressable
          testID="studio-light-color"
          accessibilityRole="button"
          accessibilityLabel={t('studio.lightColor')}
          accessibilityValue={{ text: light }}
          style={styles.lightButton}
          onPress={() => setDraft(hexToHsv(light))}
        >
          <View style={[styles.lightDot, { backgroundColor: light }]} />
          {width >= 1170 && <Text style={styles.basePillText}>{light.toUpperCase()}</Text>}
        </Pressable>
      )}
      <Pressable
        testID="studio-light-menu"
        accessibilityRole="button"
        accessibilityState={{ expanded: !!menu }}
        onPress={(e) => setMenu(pointFromEvent(e))}
        style={[styles.lightButton, styles.presetButton]}
      >
        {!customLight && <View style={[styles.lightDot, { backgroundColor: light }]} />}
        <Text style={[styles.basePillText, { flexGrow: 1 }]}>
          {t(`studio.preset.${selectedPreset}`)}
        </Text>
        <ChevronDownIcon size={14} color={tokens.textMuted} />
      </Pressable>
    </View>
  );

  const sphereStage = (
    <View style={[styles.stage, isWide && styles.stageWide, landscape && styles.flexStage]}>
      <View style={[styles.stageTop, landscape && styles.overlay]}>
        <View style={styles.basePill}>
          <View
            style={[styles.baseDot, { backgroundColor: bw ? tones[4].grayHex : tones[4].hex }]}
          />
          <Text style={styles.basePillText}>{t('studio.baseLabel', { hex: tones[4].hex })}</Text>
        </View>
        {landscape ? (
          lightMenu
        ) : bw ? (
          <View style={styles.bwBadge}>
            <Text style={styles.bwBadgeText}>{t('studio.bwBadge')}</Text>
          </View>
        ) : (
          <Text style={styles.lightBadge}>{t(`studio.preset.${preset}`)}</Text>
        )}
      </View>
      <View
        style={[styles.sphereWrap, landscape && styles.preview]}
        onLayout={landscape ? (e) => setPreviewHeight(e.nativeEvent.layout.height) : undefined}
      >
        {landscape && (
          <View style={styles.lightSlider}>
            <StudioSlider
              stacked
              label={t('studio.ambient')}
              value={ambient}
              onChange={setAmbient}
              testID="studio-ambient"
            />
          </View>
        )}
        <ShadingSphere
          tones={tones}
          bw={bw}
          size={sphereSize}
          draggable={landscape}
          lightSize={lightSize}
        />
        {landscape && (
          <View style={styles.lightSlider}>
            <StudioSlider
              stacked
              label={t('studio.lightSize')}
              value={lightSize}
              onChange={setLightSize}
              testID="studio-light-size"
            />
          </View>
        )}
      </View>
      <Text style={styles.stageCaption}>
        {bw
          ? t('studio.bwStepsCaption', {
              high: tones[0].lightness,
              base: tones[4].lightness,
              low: tones[8].lightness,
            })
          : landscape
            ? t('studio.aimLight')
            : t(`studio.presetCaption.${preset}`)}
      </Text>
    </View>
  );

  const showVivid = isWide && !landscape;
  const cardStyle = [styles.card, landscape && { paddingVertical: compact ? 4 : 8 }];
  const compareCard = bw ? (
    <View style={cardStyle}>
      <View style={styles.rowBetween}>
        <Overline>{t('studio.minStepTitle')}</Overline>
        <Text style={styles.minStepBadge}>{t('studio.minStepBadge', { gap: minStep })}</Text>
      </View>
      <View style={styles.rulerWrap} onLayout={(e) => setRulerWidth(e.nativeEvent.layout.width)}>
        {rulerWidth > 0 && (
          <Svg width={rulerWidth} height={8}>
            <Defs>
              <LinearGradient id="studio-bw-ruler" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0%" stopColor="#111111" />
                <Stop offset="100%" stopColor="#F0F0F0" />
              </LinearGradient>
            </Defs>
            <Rect width={rulerWidth} height={8} rx={4} fill="url(#studio-bw-ruler)" />
          </Svg>
        )}
        {rulerWidth > 0 &&
          tones.map((tone) => {
            const isBase = tone.step === 0;
            const pinSize = isBase ? 16 : 13;
            const left = (tone.lightness / 100) * Math.max(rulerWidth - pinSize, 0);
            return (
              <View
                key={tone.step}
                style={[
                  styles.rulerPin,
                  {
                    width: pinSize,
                    height: pinSize,
                    borderRadius: pinSize / 2,
                    left,
                    top: (20 - pinSize) / 2,
                    backgroundColor: tone.grayHex,
                    borderColor: isBase ? tokens.accentFocus : '#FFFFFF',
                    borderWidth: isBase ? 2.5 : 2,
                  },
                ]}
              />
            );
          })}
      </View>
    </View>
  ) : (
    <View style={cardStyle}>
      <Overline>{showVivid ? t('studio.compareVivid') : t('studio.compareTitle')}</Overline>
      {showVivid && (
        <View style={styles.miniStrip}>
          {tones.map((tone) => (
            <View key={tone.step} style={[styles.flex1, { backgroundColor: tone.hex }]} />
          ))}
        </View>
      )}
      {showVivid && <Text style={styles.compareSub}>{t('studio.compareMuddy')}</Text>}
      <View style={[styles.miniStrip, styles.muddyStrip]}>
        {muddy.map((hex, i) => (
          <View key={`${hex}-${i}`} style={[styles.flex1, { backgroundColor: hex }]} />
        ))}
      </View>
    </View>
  );

  const chips =
    !landscape &&
    SHADING_PRESETS.map((p) => {
      const active = p === selectedPreset;
      return (
        <Pressable
          key={p}
          testID={`shading-preset-${p}`}
          accessibilityRole="tab"
          accessibilityState={{ selected: active }}
          onPress={() => selectPreset(p)}
          style={[styles.chip, active && styles.chipActive]}
        >
          <Text style={[type.labelPill, { color: active ? tokens.textStrong : tokens.textMuted }]}>
            {t(`studio.preset.${p}`)}
          </Text>
        </Pressable>
      );
    });
  const chipRow = (
    <View style={styles.chipSection}>
      {isWide ? (
        <View style={styles.chipWrap}>{chips}</View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipScroll}
        >
          {chips}
        </ScrollView>
      )}
    </View>
  );

  const rampSection = (
    <View style={[styles.rampSection, compact && { gap: 4 }]}>
      <View style={styles.rowBetween}>
        <Overline>{bw ? t('studio.rampBwTitle') : t('studio.rampTitle')}</Overline>
        <Text style={[styles.hint, bw && styles.hintAccent]}>
          {bw ? t('studio.bwActive') : t('studio.tapToCopy')}
        </Text>
      </View>

      <View
        style={[styles.swatchBar, bw && styles.swatchBarBw, compact && { height: bw ? 50 : 44 }]}
      >
        {tones.map((tone, i) => {
          const isBase = tone.step === 0;
          const isSel = i === selectedIdx;
          const ink = tone.lightness >= 60 ? '#111318' : '#FFFFFF';
          return (
            <Pressable
              key={tone.step}
              testID={`shading-swatch-${i}`}
              accessibilityRole="button"
              accessibilityLabel={`${roleName(tone.step)} ${tone.hex}`}
              onPress={() => setSelectedIdx(i)}
              onLongPress={() => void copy(tone.hex)}
              style={[styles.swatchCell, isSel && styles.swatchSelected]}
            >
              <View style={[styles.swatchColor, { backgroundColor: tone.hex }]}>
                {isBase && <View style={styles.baseMarker} />}
              </View>
              {bw && (
                <View style={[styles.swatchGray, { backgroundColor: tone.grayHex }]}>
                  <Text style={[styles.grayText, { color: ink }]}>{tone.lightness}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </View>

      <View style={styles.stepRow}>
        {tones.map((tone, i) => {
          const isBase = tone.step === 0;
          const isSel = i === selectedIdx;
          return (
            <Text
              key={tone.step}
              style={[
                styles.stepLabel,
                isBase && styles.stepBase,
                isSel && !isBase && styles.stepSelected,
              ]}
              numberOfLines={1}
            >
              {isBase ? t('studio.base') : shadingStepLabel(tone.step)}
            </Text>
          );
        })}
      </View>

      <View testID="shading-inspect" style={styles.inspectBar}>
        <View style={styles.inspectLeft}>
          <View style={[styles.inspectChip, { backgroundColor: selected.hex }]} />
          <Text style={styles.inspectRole}>{roleName(selected.step)}</Text>
          <Text style={styles.inspectHex}>{selected.hex}</Text>
          <Text style={styles.inspectL}>{`L ${selected.lightness}%`}</Text>
        </View>
        <Pressable
          testID="shading-copy-selected"
          accessibilityRole="button"
          accessibilityLabel={t('copy.color', { color: selected.hex })}
          onPress={() => void copy(selected.hex)}
          style={({ pressed }) => [styles.copyBtn, pressed && styles.pressed]}
        >
          <CopyIcon size={14} color={tokens.accentFocus} />
          <Text style={styles.copyText}>{t('studio.copy')}</Text>
        </Pressable>
      </View>
    </View>
  );

  const sliders = (
    <View style={[styles.sliders, compact && { gap: 6 }]}>
      <StudioSlider
        testID="slider-hue-shift"
        label={t('studio.hueShift')}
        value={hueShift}
        stops={[tones[8].hex, tones[4].hex, tones[0].hex]}
        onChange={setHueShift}
      />
      <StudioSlider
        testID="slider-contrast"
        label={t('studio.contrast')}
        value={contrast}
        stops={[tokens.lineSubtle, tokens.textPrimary]}
        onChange={setContrast}
      />
    </View>
  );

  const tipCard = (
    <View style={cardStyle}>
      <Overline style={styles.tipTitle}>
        {customLight ? t('studio.lightColor') : t(`studio.tipTitle.${preset}`)}
      </Overline>
      <Text style={styles.tipBody}>
        {customLight ? t('studio.customTip') : t(`studio.tipBody.${preset}`)}
      </Text>
    </View>
  );

  const actions = (
    <View style={styles.actions}>
      <Pressable
        testID="studio-export-button"
        accessibilityRole="button"
        onPress={() => setExportOpen(true)}
        style={({ pressed }) => [styles.btnSecondary, pressed && styles.pressed]}
      >
        <Text style={styles.btnSecondaryText}>{t('common.export')}</Text>
      </Pressable>
      <Pressable
        testID="studio-use-ramp"
        accessibilityRole="button"
        onPress={onUseRamp}
        style={({ pressed }) => [styles.btnPrimary, pressed && styles.pressed]}
      >
        <Text style={styles.btnPrimaryText}>{t('studio.useRamp')}</Text>
      </Pressable>
    </View>
  );

  return (
    <>
      {!isWide && <View style={styles.modeRow}>{modeToggle}</View>}

      {isWide ? (
        <View style={[styles.workbenchRow, landscape && { flexGrow: 1 }]}>
          <View style={[styles.workbenchLeft, { width: leftColWidth }]}>
            <View
              testID="studio-base-card"
              style={[styles.baseCard, landscape ? styles.fitCard : styles.flex1]}
            >
              <View style={styles.baseCardHeader}>
                <Overline style={styles.tipTitle}>{t('studio.basePicker.cardTitle')}</Overline>
                <HexPasteInput compact value={activeBase} onChangeHex={handleSelectHex} />
              </View>
              <BasePickerControls
                hsv={localHsv}
                activeHex={activeBase}
                paletteSwatches={paletteSwatches}
                wheelSize={wheelSize}
                pillHeight={36}
                landscape={landscape}
                wheelBoxStyle={landscape ? styles.fitWheel : { flex: 1, minHeight: wheelSize + 16 }}
                onChangeHsv={handleChangeHsv}
                onSelectHex={handleSelectHex}
              />
              <Text style={styles.liveNote}>{t('studio.basePicker.liveNote')}</Text>
            </View>
            {tipCard}
          </View>
          <View style={[styles.workbenchRight, landscape && { gap: compact ? 4 : 10 }]}>
            {sphereStage}
            {!landscape && chipRow}
            {rampSection}
            {sliders}
            {compareCard}
            {!landscape && <View style={styles.spacer} />}
            {actions}
          </View>
        </View>
      ) : (
        <View style={styles.mobileCol}>
          <BaseColorStrip
            activeHex={activeBase}
            paletteSwatches={paletteSwatches}
            onSelectHex={handleSelectHex}
            onOpenPicker={() => setPickerOpen(true)}
          />
          {sphereStage}
          {chipRow}
          {rampSection}
          {sliders}
          {tipCard}
          {compareCard}
          {actions}
        </View>
      )}

      {!isWide && (
        <BasePickerModal
          visible={pickerOpen}
          onClose={() => setPickerOpen(false)}
          hsv={localHsv}
          activeHex={activeBase}
          paletteSwatches={paletteSwatches}
          tones={tones}
          preset={preset}
          bw={bw}
          onChangeHsv={handleChangeHsv}
          onSelectHex={handleSelectHex}
        />
      )}

      {landscape && (
        <PopoverMenu
          at={menu}
          items={SHADING_PRESETS.length + 1}
          width={218}
          onClose={() => setMenu(null)}
        >
          {([...SHADING_PRESETS, 'custom'] as const).map((choice) => (
            <Pressable
              key={choice}
              testID={`shading-preset-${choice}`}
              accessibilityRole="menuitem"
              accessibilityState={{ selected: choice === selectedPreset }}
              style={({ pressed }) => [
                styles.option,
                (pressed || choice === selectedPreset) && styles.chipActive,
              ]}
              onPress={() => selectPreset(choice)}
            >
              <View
                style={[
                  styles.lightDot,
                  {
                    backgroundColor:
                      choice === 'custom' ? (customLight ?? light) : LIGHT_COLORS[choice],
                  },
                ]}
              />
              <Text style={[type.labelPill, { color: tokens.textPrimary }]}>
                {t(`studio.preset.${choice}`)}
              </Text>
            </Pressable>
          ))}
        </PopoverMenu>
      )}
      {draft && (
        <LightPickerModal
          hsv={draft}
          onChange={setDraft}
          onClose={() => setDraft(null)}
          onApply={() => {
            setCustomLight(light);
            setDraft(null);
          }}
        />
      )}

      <BottomSheet
        testID="studio-export-sheet"
        visible={exportOpen}
        onClose={() => setExportOpen(false)}
        title={studioLabel(source)}
        subtitle={t('common.colors', { count: tones.length })}
        palette={tones.map((tone) => tone.hex)}
      >
        {EXPORT_FORMATS.map(({ format, app, ext }) => (
          <SheetAction
            key={format}
            icon={FileIcon}
            label={t('export.to', { app })}
            ext={ext}
            onPress={() => {
              setExportOpen(false);
              void exportPalette(
                format,
                tones.map((tone) => tone.hex),
                `${unsavedName()} - ${t(`studio.preset.${selectedPreset}`)}`,
              );
            }}
          />
        ))}
        <SheetAction
          label={t('common.cancel')}
          tone="cancel"
          onPress={() => setExportOpen(false)}
        />
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  modeRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  modeToggle: {
    flexDirection: 'row',
    padding: 3,
    gap: 2,
    borderRadius: radius.sm,
    backgroundColor: tokens.surfaceRaised,
  },
  modeBtn: {
    height: 26,
    paddingHorizontal: 12,
    borderRadius: radius.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeBtnActive: {
    backgroundColor: tokens.surfaceSegmentOn,
  },
  workbenchRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 20,
  },
  workbenchLeft: {
    gap: 16,
  },
  workbenchRight: {
    flex: 1,
    gap: 14,
  },
  baseCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: tokens.lineCurrent,
    backgroundColor: tokens.surfaceCard,
    paddingVertical: 18,
    paddingHorizontal: 16,
    gap: 14,
  },
  baseCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  liveNote: {
    ...type.caption,
    color: tokens.textMuted,
  },
  mobileCol: {
    gap: 14,
  },
  stage: {
    height: 196,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: tokens.lineSubtle,
    backgroundColor: tokens.bgCanvas,
    padding: 12,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  stageWide: {
    height: 244,
    padding: 14,
  },
  fitWheel: { height: 0, flexGrow: 1, minHeight: 144 },
  fitCard: {
    flexGrow: 1,
    paddingVertical: 10,
    gap: 8,
  },
  flexStage: {
    height: 'auto',
    flexGrow: 1,
    padding: 6,
  },
  lightMenu: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  presetButton: { minWidth: 140 },
  lightButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: tokens.surfaceRaised,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
    paddingHorizontal: 10,
    height: 34,
  },
  lightDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
  },
  option: {
    height: control.touch,
    paddingHorizontal: 12,
    gap: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.sm,
  },
  lightSlider: { width: '27%', maxWidth: 260, paddingTop: 32 },
  overlay: {
    zIndex: 1,
    position: 'absolute',
    top: 10,
    left: 12,
    right: 12,
  },
  preview: {
    height: 0,
    flexGrow: 1,
    minHeight: 110,
    flexDirection: 'row',
    paddingHorizontal: 10,
    justifyContent: 'space-between',
  },
  stageTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  basePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: tokens.lineSubtle,
    backgroundColor: tokens.surfacePanel,
  },
  baseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  basePillText: {
    ...type.monoTiny,
    color: tokens.textPrimary,
  },
  lightBadge: {
    ...type.caption,
    color: tokens.textMuted,
  },
  bwBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: tokens.surfaceSelected,
  },
  bwBadgeText: {
    ...type.monoTiny,
    color: tokens.accentFocus,
  },
  sphereWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageCaption: {
    ...type.caption,
    color: tokens.textMuted,
    textAlign: 'center',
  },
  chipSection: {
    gap: 8,
  },
  chipScroll: {
    gap: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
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
  rampSection: {
    gap: 6,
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
  hintAccent: {
    color: tokens.accentFocus,
  },
  swatchBar: {
    height: 60,
    flexDirection: 'row',
    borderRadius: 14,
    overflow: 'hidden',
  },
  swatchBarBw: {
    height: 68,
  },
  swatchCell: {
    flex: 1,
    flexDirection: 'column',
  },
  swatchSelected: {
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  swatchColor: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  baseMarker: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: tokens.bgApp,
  },
  swatchGray: {
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grayText: {
    ...type.monoTiny,
  },
  stepRow: {
    flexDirection: 'row',
  },
  stepLabel: {
    ...type.monoTiny,
    flex: 1,
    textAlign: 'center',
    color: tokens.textMuted,
  },
  stepBase: {
    fontFamily: fonts.semibold,
    color: tokens.textStrong,
  },
  stepSelected: {
    fontFamily: fonts.semibold,
    color: tokens.textPrimary,
  },
  inspectBar: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: tokens.lineSubtle,
    backgroundColor: tokens.surfaceCard,
  },
  inspectLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  inspectChip: {
    width: 16,
    height: 16,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  inspectRole: {
    ...type.labelTab,
    color: tokens.textStrong,
  },
  inspectHex: {
    ...type.monoSmall,
    color: tokens.textPrimary,
  },
  inspectL: {
    ...type.monoTiny,
    color: tokens.textMuted,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: radius.xs,
  },
  copyText: {
    ...type.caption,
    color: tokens.accentFocus,
  },
  sliders: {
    gap: 10,
  },
  card: {
    gap: 6,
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
  minStepBadge: {
    ...type.monoTiny,
    color: tokens.textStrong,
  },
  rulerWrap: {
    height: 20,
    justifyContent: 'center',
  },
  rulerPin: {
    position: 'absolute',
  },
  miniStrip: {
    height: 26,
    flexDirection: 'row',
    borderRadius: 8,
    overflow: 'hidden',
  },
  muddyStrip: {
    height: 22,
    borderRadius: 6,
  },
  compareSub: {
    ...type.monoTiny,
    color: tokens.textMuted,
    marginTop: 2,
  },
  flex1: {
    flex: 1,
  },
  spacer: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 2,
  },
  btnSecondary: {
    height: control.lg,
    paddingHorizontal: 18,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSecondaryText: {
    ...type.labelButton,
    color: tokens.textStrong,
  },
  btnPrimary: {
    flex: 1,
    height: control.lg,
    borderRadius: radius.md,
    backgroundColor: tokens.buttonPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimaryText: {
    ...type.labelButton,
    color: tokens.textOnPrimary,
  },
  pressed: {
    opacity: 0.8,
  },
});
