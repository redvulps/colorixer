import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ScenePanel } from '@/src/components/Studio/ScenePanel';
import { ShadingPanel } from '@/src/components/Studio/ShadingPanel';
import { ValuesPanel } from '@/src/components/Studio/ValuesPanel';
import { useTopInset } from '@/src/hooks/useTopInset';
import { t } from '@/src/i18n';
import { usePalette } from '@/src/state/palettes';
import { colors as tokens, radius, type } from '@/src/theme/tokens';
import type { StudioTool } from '@/src/utils/studio';
import { stageLayout } from '@/src/utils/studioLayout';

const TOOLS: readonly StudioTool[] = ['shading', 'values', 'scene'];

interface StudioViewProps {
  layout: 'phone' | 'tablet' | 'desktop';
  topInset?: number;
  bottomInset?: number;
  onApplied?: () => void;
}

/** Shared Studio content with its Shading / Values / Scene switcher, reused across all layouts */
export function StudioView({ layout, topInset = 0, bottomInset = 0, onApplied }: StudioViewProps) {
  const { studioTool, setStudioTool } = usePalette();
  const window = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  const { width, height } = size ?? window;
  const insets = { top: topInset, bottom: bottomInset, left, right };
  // The switcher stays in place when the tool changes
  const { switcher } = stageLayout({ width, height, insets, rampHeight: 0, popover: null });
  const isWide = layout !== 'phone' && width >= 700;
  const maxWidth = isWide ? (width > height ? undefined : 1020) : 560;

  return (
    <View
      testID="studio-screen"
      style={[styles.root, !size && styles.unmeasured]}
      onLayout={({ nativeEvent }) => {
        const next = nativeEvent.layout;
        setSize({ width: next.width, height: next.height });
      }}
    >
      {studioTool === 'shading' ? (
        <ShadingPanel size={size} insets={insets} onApplied={onApplied} />
      ) : (
        <ScrollView
          style={{ marginTop: switcher.y + switcher.height + 8 }}
          contentContainerStyle={{
            flexGrow: 1,
            paddingTop: 8,
            paddingBottom: 24 + bottomInset,
            paddingLeft: switcher.x,
            paddingRight: 16 + right,
          }}
        >
          <View testID="studio-column" style={[styles.column, { maxWidth }]}>
            {studioTool === 'values' && <ValuesPanel onApplied={onApplied} />}
            {studioTool === 'scene' && <ScenePanel onApplied={onApplied} />}
          </View>
        </ScrollView>
      )}
      <View
        style={[
          styles.switcher,
          { left: switcher.x, top: switcher.y, width: switcher.width, height: switcher.height },
        ]}
        accessibilityRole="tablist"
      >
        {TOOLS.map((tool) => {
          const active = tool === studioTool;
          return (
            <Pressable
              key={tool}
              testID={`studio-tab-${tool}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={() => setStudioTool(tool)}
              style={[styles.tool, active && styles.toolActive]}
            >
              <Text
                numberOfLines={1}
                style={[type.labelButton, { color: active ? tokens.textStrong : tokens.textMuted }]}
              >
                {t(`studio.tab.${tool}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Studio tab on phones */
export function StudioScreen() {
  const router = useRouter();
  const topInset = useTopInset();
  return <StudioView layout="phone" topInset={topInset} onApplied={() => router.navigate('/')} />;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: tokens.bgApp,
  },
  unmeasured: {
    opacity: 0,
  },
  column: {
    width: '100%',
    alignSelf: 'center',
    gap: 14,
  },
  switcher: {
    position: 'absolute',
    flexDirection: 'row',
    padding: 3,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: tokens.lineDefault,
    backgroundColor: tokens.surfaceRaised,
  },
  tool: {
    flex: 1,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolActive: {
    backgroundColor: tokens.surfaceSegmentOn,
  },
});
