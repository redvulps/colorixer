import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BaseColorIcon, FloorIcon, LightIcon, TonesIcon } from '@/src/components/icons';
import { type MessageKey, t } from '@/src/i18n';
import { iconTone, radius, shadows, colors as tokens, type } from '@/src/theme/tokens';
import type { StageLayout } from '@/src/utils/studioLayout';

export const DOCK_TOOLS = ['base', 'light', 'floor', 'tones'] as const;
export type DockTool = (typeof DOCK_TOOLS)[number];

const LABELS: Record<DockTool, MessageKey> = {
  base: 'studio.base',
  light: 'studio.light',
  floor: 'studio.floor',
  tones: 'studio.tones',
};

const PADDING = 6;
const GAP = 4;
/** Least width left for the button that applies the ramp */
const APPLY = 88;
const LABEL_ROOM = 48;

/** Size of a dock button along the dock */
function buttonSize({ dock, side }: StageLayout): number {
  const inner = (side ? dock.height : dock.width) - 2 * PADDING - 2;
  if (side) return Math.min(52, (inner - 3 * GAP) / 4);
  return Math.min(56, (inner - 4 * GAP - APPLY) / 4);
}

/** Center of a dock button, for the popover's caret */
export function dockAnchor(layout: StageLayout, tool: DockTool): number {
  const size = buttonSize(layout);
  const start = layout.side ? layout.dock.y : layout.dock.x;
  return start + 1 + PADDING + DOCK_TOOLS.indexOf(tool) * (size + GAP) + size / 2;
}

interface StudioDockProps {
  layout: StageLayout;
  open: DockTool | null;
  onOpen: (tool: DockTool) => void;
  /** Colors the icons show */
  fills: { base: string; light: string; floor: string };
  /** The button that applies the ramp, at the end of a horizontal dock */
  children?: React.ReactNode;
}

/** The Studio's tools: each opens a popover next to it */
export function StudioDock({ layout, open, onOpen, fills, children }: StudioDockProps) {
  const { side, dock } = layout;
  const size = buttonSize(layout);
  return (
    <View
      testID="studio-dock"
      style={[
        styles.dock,
        side && styles.column,
        { left: dock.x, top: dock.y, width: dock.width, height: dock.height },
      ]}
    >
      {DOCK_TOOLS.map((tool) => {
        const active = tool === open;
        const icon = { size: 22, color: active ? iconTone.strong : iconTone.secondary };
        return (
          <Pressable
            key={tool}
            testID={`studio-dock-${tool}`}
            accessibilityRole="button"
            accessibilityLabel={t(LABELS[tool])}
            accessibilityState={{ expanded: active }}
            onPress={() => onOpen(tool)}
            style={({ pressed }) => [
              styles.button,
              side ? { height: size } : { width: size },
              (active || pressed) && styles.buttonOpen,
            ]}
          >
            {tool === 'base' && <BaseColorIcon {...icon} fill={fills.base} />}
            {tool === 'light' && <LightIcon {...icon} fill={fills.light} />}
            {tool === 'floor' && <FloorIcon {...icon} fill={fills.floor} />}
            {tool === 'tones' && <TonesIcon {...icon} />}
            {(!side || size >= LABEL_ROOM) && (
              <Text
                numberOfLines={1}
                style={[type.labelTab, { color: active ? tokens.textStrong : tokens.textMuted }]}
              >
                {t(LABELS[tool])}
              </Text>
            )}
          </Pressable>
        );
      })}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    position: 'absolute',
    flexDirection: 'row',
    gap: GAP,
    padding: PADDING,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
    backgroundColor: tokens.surfaceRaised,
    ...shadows.menu,
  },
  column: {
    flexDirection: 'column',
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    borderRadius: radius.md,
  },
  buttonOpen: {
    backgroundColor: tokens.surfaceSegmentOn,
  },
});
