import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { ShadingLight } from './ShadingLight';
import { SphereStage } from './SphereStage';
import { HexPasteInput, pickPaletteSwatches, StudioColorPicker } from './StudioColorPicker';
import { dockAnchor, type DockTool, StudioDock } from './StudioDock';
import { StudioPopover } from './StudioPopover';
import { rampHeight, StudioRamp } from './StudioRamp';

import { ChevronDownIcon, ExportIcon, FileIcon, InfoIcon } from '@/src/components/icons';
import { StudioSlider } from '@/src/components/StudioSlider';
import { BottomSheet, Overline, SheetAction, useToast } from '@/src/components/ui';
import { EXPORT_FORMATS, exportPalette, haptic, unsavedName } from '@/src/hooks/usePaletteActions';
import { t } from '@/src/i18n';
import { studioLabel, usePalette } from '@/src/state/palettes';
import { iconTone, radius, colors as tokens, type } from '@/src/theme/tokens';
import {
  addFloorBounce,
  clampHighlight,
  DEFAULT_HIGHLIGHT,
  floorBounce,
  type Highlight,
} from '@/src/utils/sphereScene';
import {
  generateMuddyRamp,
  generateShadingRamp,
  LIGHT_COLORS,
  type ShadingPreset,
  SKY_COLORS,
} from '@/src/utils/studio';
import { stageLayout } from '@/src/utils/studioLayout';

const NEUTRAL_FLOOR = '#7d7884';
/** Popover height before it is measured */
const POPOVER = 256;
/** Height of the hint under the sphere, with room to spare */
const HINT = 44;

interface ShadingPanelProps {
  /** Size of the Studio area, or null until it is measured */
  size: { width: number; height: number } | null;
  insets: { top: number; bottom: number; left: number; right: number };
  onApplied?: () => void;
}

/**
 * The shading studio: a path-traced sphere fills the screen, with the 9-tone ramp it gives above
 * and the base color, light, floor and tone settings in popovers.
 */
export function ShadingPanel({ size, insets, onApplied }: ShadingPanelProps) {
  const { colors, base, studioBase, setStudioBase, useStudio: applyStudio } = usePalette();
  const window = useWindowDimensions();
  const toast = useToast();
  const root = useRef<React.ComponentRef<typeof View>>(null);

  const [preset, setPreset] = useState<ShadingPreset>('warm');
  const [customLight, setCustomLight] = useState<string | null>(null);
  const [ambient, setAmbient] = useState(0.3);
  const [lightSize, setLightSize] = useState(0.65);
  const [highlight, setHighlight] = useState<Highlight>(DEFAULT_HIGHLIGHT);
  const [floor, setFloor] = useState(NEUTRAL_FLOOR);
  const [hueShift, setHueShift] = useState(0.65);
  const [contrast, setContrast] = useState(0.7);

  const [bw, setBw] = useState(false);
  const [open, setOpen] = useState<DockTool | null>(null);
  const [lightPicker, setLightPicker] = useState(false);
  const [tip, setTip] = useState(false);
  const [popoverHeight, setPopoverHeight] = useState(POPOVER);
  const [selected, setSelected] = useState<number | null>(null);
  const [aimed, setAimed] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [keyboardTop, setKeyboardTop] = useState<number>();

  const activeBase = studioBase ?? base;
  const light = customLight ?? LIGHT_COLORS[preset];
  const sky = SKY_COLORS[preset];
  const selectedPreset = customLight ? 'custom' : preset;
  const source = { kind: 'shading', preset: selectedPreset } as const;

  // What the lamp gives by itself. The tracer adds the light the floor sends back.
  const direct = useMemo(
    () =>
      generateShadingRamp(activeBase, preset, hueShift, contrast, {
        light,
        ambient,
        size: lightSize,
      }),
    [activeBase, preset, hueShift, contrast, light, ambient, lightSize],
  );
  // While the light is dragged the sphere comes first, and the palette follows
  const settledHighlight = useDeferredValue(highlight);
  const bounce = useMemo(
    () => floorBounce(settledHighlight, lightSize, ambient),
    [settledHighlight, lightSize, ambient],
  );
  const tones = useMemo(
    () => addFloorBounce(direct, bounce, { base: activeBase, light, sky, floor }),
    [direct, bounce, activeBase, light, sky, floor],
  );
  const muddy = useMemo(() => generateMuddyRamp(activeBase, contrast), [activeBase, contrast]);
  const swatches = useMemo(() => pickPaletteSwatches(colors), [colors]);

  const { width, height } = size ?? window;
  const layout = stageLayout({
    width,
    height,
    insets,
    rampHeight: rampHeight(bw),
    popover: open && popoverHeight,
    keyboardTop,
  });
  const { ball, side } = layout;
  const hintTop = ball.cy + ball.r * 1.4;

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', ({ endCoordinates }) =>
      root.current?.measureInWindow((_x, y) => setKeyboardTop(endCoordinates.screenY - y)),
    );
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardTop(undefined));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const close = useCallback(() => {
    if (lightPicker) setLightPicker(false);
    else setOpen(null);
  }, [lightPicker]);
  const onOpen = (tool: DockTool) => {
    setOpen(tool === open ? null : tool);
    setLightPicker(false);
    setTip(false);
    setSelected(null);
  };

  const latest = useRef(ball.r);
  latest.current = ball.r;
  const aim = useMemo(() => {
    let start = { x: 0, y: 0 };
    const to = (x: number, y: number) => {
      const r = latest.current;
      setHighlight(clampHighlight({ x: x / r - 1, y: y / r - 1 }));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: ({ nativeEvent }) => {
        start = { x: nativeEvent.locationX, y: nativeEvent.locationY };
        setAimed(true);
        to(start.x, start.y);
      },
      onPanResponderMove: (_, { dx, dy }) => to(start.x + dx, start.y + dy),
    });
  }, []);
  const turnLight = (way: number) => {
    const reach = Math.max(0.4, Math.hypot(highlight.x, highlight.y));
    const angle = Math.atan2(highlight.y, highlight.x) + (way * Math.PI) / 8;
    setHighlight(clampHighlight({ x: reach * Math.cos(angle), y: reach * Math.sin(angle) }));
  };

  const onUseRamp = () => {
    applyStudio({ colors: tones.map((tone) => tone.hex), base: activeBase, source });
    haptic();
    toast(t('toast.studioApplied', { kind: studioLabel(source) }));
    onApplied?.();
  };

  const apply = (
    <Pressable
      testID="studio-use-ramp"
      accessibilityRole="button"
      onPress={onUseRamp}
      style={({ pressed }) => [
        styles.apply,
        side ? { width: layout.actions.applyWidth } : styles.grow,
        pressed && styles.pressed,
      ]}
    >
      <Text style={styles.applyText} numberOfLines={1}>
        {t('studio.useRamp')}
      </Text>
    </Pressable>
  );

  const popover = open && {
    layout: layout.popover,
    side,
    anchor: dockAnchor(layout, open),
    height: popoverHeight,
    onHeight: setPopoverHeight,
    onClose: close,
  };

  return (
    <View ref={root} collapsable={false} style={StyleSheet.absoluteFill}>
      {size && (
        <SphereStage
          width={width}
          height={height}
          scene={{
            tones: direct.map((tone) => tone.hex),
            base: activeBase,
            light,
            sky,
            floor,
            highlight,
            lightSize,
            ambient,
          }}
          ball={ball}
          bw={bw}
          handle={open === null || open === 'light'}
        />
      )}
      {open && (
        <Pressable
          testID="studio-stage"
          accessible={false}
          style={StyleSheet.absoluteFill}
          onPress={() => setOpen(null)}
        />
      )}
      <View
        testID="studio-light-direction"
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t('studio.aimLight')}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent }) =>
          turnLight(nativeEvent.actionName === 'increment' ? 1 : -1)
        }
        style={{
          position: 'absolute',
          left: ball.cx - ball.r,
          top: ball.cy - ball.r,
          width: 2 * ball.r,
          height: 2 * ball.r,
          borderRadius: ball.r,
        }}
        {...aim.panHandlers}
      />
      {!open && !aimed && hintTop + HINT < layout.dock.y && (
        <View pointerEvents="none" style={[styles.hintRow, { top: hintTop }]}>
          <Text style={styles.hint}>{t('studio.aimLight')}</Text>
        </View>
      )}

      <StudioRamp
        tones={tones}
        bw={bw}
        box={layout.ramp}
        selected={selected}
        onSelect={setSelected}
      />
      <View style={[styles.actions, { top: layout.actions.top, right: layout.actions.right }]}>
        <Pressable
          testID="shading-mode-bw"
          accessibilityRole="switch"
          accessibilityLabel={t('studio.modeBw')}
          accessibilityState={{ checked: bw }}
          onPress={() => setBw(!bw)}
          style={[styles.action, styles.bw, bw && styles.bwOn]}
        >
          <Text style={[type.labelPill, { color: bw ? tokens.inverseText : tokens.textSecondary }]}>
            {t('studio.modeBw')}
          </Text>
        </Pressable>
        <Pressable
          testID="studio-export-button"
          accessibilityRole="button"
          accessibilityLabel={t('common.export')}
          onPress={() => setExportOpen(true)}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          <ExportIcon size={22} color={iconTone.secondary} />
        </Pressable>
        {side && apply}
      </View>
      <StudioDock
        layout={layout}
        open={open}
        onOpen={onOpen}
        fills={{ base: activeBase, light, floor }}
      >
        {!side && apply}
      </StudioDock>

      {popover && open === 'base' && (
        <StudioPopover
          {...popover}
          testID="studio-popover-base"
          title={t('studio.basePicker.title')}
          accessory={<HexPasteInput kind="base" value={activeBase} onChangeHex={setStudioBase} />}
        >
          <StudioColorPicker
            kind="base"
            value={activeBase}
            swatches={swatches}
            onChange={setStudioBase}
          />
        </StudioPopover>
      )}
      {popover && open === 'floor' && (
        <StudioPopover
          {...popover}
          testID="studio-popover-floor"
          title={t('studio.floorColor')}
          accessory={<HexPasteInput kind="floor" value={floor} onChangeHex={setFloor} />}
        >
          <StudioColorPicker
            kind="floor"
            value={floor}
            swatches={[...new Set([NEUTRAL_FLOOR, ...swatches])]}
            onChange={setFloor}
          />
        </StudioPopover>
      )}
      {popover && open === 'light' && lightPicker && (
        <StudioPopover
          {...popover}
          testID="studio-popover-light-color"
          title={t('studio.lightColor')}
          leading={
            <Pressable
              testID="studio-light-back"
              accessibilityRole="button"
              accessibilityLabel={t('studio.backToLight')}
              hitSlop={8}
              onPress={close}
              style={styles.back}
            >
              <ChevronDownIcon size={18} color={iconTone.secondary} />
            </Pressable>
          }
          accessory={<HexPasteInput kind="light" value={light} onChangeHex={setCustomLight} />}
        >
          <StudioColorPicker
            kind="light"
            value={light}
            swatches={Object.values(LIGHT_COLORS)}
            onChange={setCustomLight}
          />
        </StudioPopover>
      )}
      {popover && open === 'light' && !lightPicker && (
        <StudioPopover
          {...popover}
          testID="studio-popover-light"
          title={t('studio.light')}
          accessory={
            <Pressable
              testID="studio-light-tip"
              accessibilityRole="button"
              accessibilityLabel={t('studio.tip')}
              accessibilityState={{ expanded: tip }}
              hitSlop={10}
              onPress={() => setTip(!tip)}
            >
              <InfoIcon size={24} color={tip ? tokens.accentFocus : iconTone.secondary} />
            </Pressable>
          }
        >
          <ShadingLight
            selected={selectedPreset}
            light={light}
            size={lightSize}
            ambient={ambient}
            caption={
              tip
                ? t(customLight ? 'studio.customTip' : `studio.tipBody.${preset}`)
                : customLight
                  ? null
                  : t(`studio.presetCaption.${preset}`)
            }
            onPreset={(choice) => {
              if (choice === 'custom') {
                setCustomLight(light);
                return;
              }
              setPreset(choice);
              setCustomLight(null);
            }}
            onPickColor={() => setLightPicker(true)}
            onSize={setLightSize}
            onAmbient={setAmbient}
          />
        </StudioPopover>
      )}
      {popover && open === 'tones' && (
        <StudioPopover {...popover} testID="studio-popover-tones" title={t('studio.tones')}>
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
          <CompareStrip label={t('studio.compareVivid')} colors={tones.map((tone) => tone.hex)} />
          <CompareStrip label={t('studio.compareMuddy')} colors={muddy} />
        </StudioPopover>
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
    </View>
  );
}

function CompareStrip({ label, colors }: { label: string; colors: string[] }) {
  return (
    <View style={styles.compare}>
      <Overline>{label}</Overline>
      <View style={styles.strip}>
        {colors.map((hex, i) => (
          <View key={i} style={[styles.grow, { backgroundColor: hex }]} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: {
    flex: 1,
  },
  hintRow: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
  },
  hint: {
    ...type.caption,
    paddingHorizontal: 20,
    paddingVertical: 7,
    overflow: 'hidden',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
    backgroundColor: tokens.surfaceRaised,
    color: tokens.textSecondary,
    textAlign: 'center',
  },
  actions: {
    position: 'absolute',
    flexDirection: 'row',
    gap: 8,
  },
  action: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
    backgroundColor: tokens.surfaceRaised,
  },
  bw: {
    width: 52,
  },
  bwOn: {
    borderColor: tokens.inverseSurface,
    backgroundColor: tokens.inverseSurface,
  },
  apply: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    backgroundColor: tokens.buttonPrimary,
  },
  applyText: {
    ...type.labelButton,
    color: tokens.textOnPrimary,
  },
  back: {
    transform: [{ rotate: '90deg' }],
  },
  compare: {
    gap: 6,
  },
  strip: {
    height: 22,
    flexDirection: 'row',
    overflow: 'hidden',
    borderRadius: 8,
  },
  pressed: {
    opacity: 0.75,
  },
});
