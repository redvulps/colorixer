import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  BaseColorIcon,
  FloorIcon,
  LightIcon,
  MaterialIcon,
  TonesIcon,
} from '@/src/components/icons';
import { type MessageKey, t } from '@/src/i18n';
import { iconTone, radius, shadows, colors as tokens, type } from '@/src/theme/tokens';
import type { StageLayout } from '@/src/utils/studioLayout';

export const DOCK_TOOLS = ['base', 'material', 'light', 'floor', 'tones'] as const;
export type DockTool = (typeof DOCK_TOOLS)[number];

const LABELS: Record<DockTool, MessageKey> = {
  base: 'studio.base',
  material: 'studio.material',
  light: 'studio.light',
  floor: 'studio.floor',
  tones: 'studio.tones',
};

const PADDING = 6;
const GAP = 4;
/** Least width left for the button that applies the ramp, with its label in one line or in two */
const APPLY = { line: 88, lines: 58 };
/** Below this a dock button in the bar is too narrow for its label */
const LEAST = 47;
/** Below these the labels get smaller, or go away from a short column */
const LABEL_ROOM = { bar: 50, column: 44 };

const inside = (length: number) => length - 2 * PADDING - 2;
const barButton = ({ dock }: StageLayout, apply: number) =>
  (inside(dock.width) - DOCK_TOOLS.length * GAP - apply) / DOCK_TOOLS.length;

/** Whether the bar only has room for the label of its last button in two lines */
export const isTight = (layout: StageLayout) =>
  !layout.side && barButton(layout, APPLY.line) < LEAST;

/** Size of a dock button along the dock */
function buttonSize(layout: StageLayout): number {
  const { dock, side } = layout;
  const count = DOCK_TOOLS.length;
  if (side) return Math.min(52, (inside(dock.height) - (count - 1) * GAP) / count);
  return Math.min(56, barButton(layout, isTight(layout) ? APPLY.lines : APPLY.line));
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
            {tool === 'material' && <MaterialIcon {...icon} />}
            {tool === 'light' && <LightIcon {...icon} fill={fills.light} />}
            {tool === 'floor' && <FloorIcon {...icon} fill={fills.floor} />}
            {tool === 'tones' && <TonesIcon {...icon} />}
            {(!side || size >= LABEL_ROOM.column) && (
              <Text
                numberOfLines={1}
                style={[
                  type.labelTab,
                  !side && size < LABEL_ROOM.bar && styles.labelSmall,
                  { color: active ? tokens.textStrong : tokens.textMuted },
                ]}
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
  labelSmall: {
    fontSize: 11,
  },
  buttonOpen: {
    backgroundColor: tokens.surfaceSegmentOn,
  },
});
