import React, { useEffect } from 'react';
import { BackHandler, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { colors as tokens, radius, shadows, type } from '@/src/theme/tokens';
import type { StageLayout } from '@/src/utils/studioLayout';

const CARET = { long: 18, short: 9 };

interface StudioPopoverProps {
  title: string;
  /** Control at the right of the title */
  accessory?: React.ReactNode;
  /** Control at the left of the title */
  leading?: React.ReactNode;
  layout: StageLayout['popover'];
  side: boolean;
  /** Center of the button it belongs to, along the dock */
  anchor: number;
  height: number;
  onHeight: (height: number) => void;
  onClose: () => void;
  children: React.ReactNode;
  testID: string;
}

/**
 * Card next to a dock button. Unlike a menu it leaves the rest of the screen in reach, so the light
 * can be aimed while it is open. Back (or Escape) closes it.
 */
export function StudioPopover({
  title,
  accessory,
  leading,
  layout,
  side,
  anchor,
  height,
  onHeight,
  onClose,
  children,
  testID,
}: StudioPopoverProps) {
  useEffect(() => {
    if (Platform.OS === 'web') {
      const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [onClose]);

  const shown = Math.min(height, layout.maxHeight);
  const top = layout.bottom - shown;
  const caret = side
    ? { left: layout.x - CARET.short + 1, top: anchor - CARET.long / 2 }
    : { left: anchor - CARET.long / 2, top: layout.bottom - 1 };
  const pointsAtDock =
    layout.docked && (!side || (anchor > top + radius.lg && anchor < layout.bottom - radius.lg));

  return (
    <>
      <View
        testID={testID}
        style={[styles.card, { left: layout.x, top, width: layout.width, height: shown }]}
      >
        <ScrollView
          scrollEnabled={height > layout.maxHeight}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View
            style={styles.content}
            onLayout={(e) => onHeight(Math.ceil(e.nativeEvent.layout.height) + 2)}
          >
            <View style={styles.header}>
              {leading}
              <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
                {title}
              </Text>
              {accessory}
            </View>
            {children}
          </View>
        </ScrollView>
      </View>
      {pointsAtDock && (
        <View pointerEvents="none" style={[styles.caret, caret]}>
          <Svg
            width={side ? CARET.short : CARET.long}
            height={side ? CARET.long : CARET.short}
            fill={tokens.surfaceRaised}
          >
            <Path d={side ? 'M9 0L0 9L9 18z' : 'M0 0L9 9L18 0z'} />
          </Svg>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    overflow: 'hidden',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
    backgroundColor: tokens.surfaceRaised,
    ...shadows.menu,
  },
  content: {
    padding: 15,
    gap: 12,
  },
  header: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    ...type.titleSheet,
    flex: 1,
    color: tokens.textStrong,
  },
  caret: {
    position: 'absolute',
  },
});
