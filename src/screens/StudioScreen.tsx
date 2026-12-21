import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { ScenePanel } from '@/src/components/Studio/ScenePanel';
import { ShadingPanel } from '@/src/components/Studio/ShadingPanel';
import { ValuesPanel } from '@/src/components/Studio/ValuesPanel';
import { AppBar } from '@/src/components/ui';
import { useTopInset } from '@/src/hooks/useTopInset';
import { t } from '@/src/i18n';
import { usePalette } from '@/src/state/palettes';
import { colors as tokens, radius, type } from '@/src/theme/tokens';
import type { StudioTool } from '@/src/utils/studio';

const TOOLS: readonly StudioTool[] = ['shading', 'values', 'scene'];

interface StudioViewProps {
  layout: 'phone' | 'tablet' | 'desktop';
  bottomInset?: number;
  onApplied?: () => void;
}

/** Shared Studio content with Sombrear / Valores / Cena switcher, reused across all layouts */
export function StudioView({ layout, bottomInset = 0, onApplied }: StudioViewProps) {
  const { studioTool, setStudioTool } = usePalette();
  const { width, height } = useWindowDimensions();
  const [shadingBw, setShadingBw] = useState(false);

  const isWide = layout !== 'phone' && width >= 700;
  const landscape = isWide && width > height;
  const fit = landscape && studioTool === 'shading';
  const maxWidth = landscape ? undefined : isWide ? 1020 : 560;

  return (
    <ScrollView
      testID="studio-screen"
      style={styles.scroll}
      contentContainerStyle={[
        styles.content,
        layout === 'phone' ? styles.phonePad : styles.widePad,
        { paddingBottom: 24 + bottomInset },
        fit && { paddingTop: 8, paddingBottom: 8 + bottomInset },
      ]}
    >
      <View
        testID="studio-column"
        style={[styles.column, { maxWidth }, fit && { flexGrow: 1, gap: 8 }]}
      >
        <View style={isWide ? styles.headerRow : undefined}>
          <View style={[styles.subtabs, isWide && styles.subtabsWide]} accessibilityRole="tablist">
            {TOOLS.map((tool) => {
              const active = tool === studioTool;
              return (
                <Pressable
                  key={tool}
                  testID={`studio-tab-${tool}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setStudioTool(tool)}
                  style={[styles.subtab, active && styles.subtabActive]}
                >
                  <Text
                    style={[
                      type.labelButton,
                      { color: active ? tokens.textStrong : tokens.textMuted },
                    ]}
                  >
                    {t(`studio.tab.${tool}`)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {isWide && studioTool === 'shading' && (
            <View style={styles.modeToggle}>
              <Pressable
                testID="shading-mode-color"
                accessibilityRole="tab"
                accessibilityState={{ selected: !shadingBw }}
                onPress={() => setShadingBw(false)}
                style={[styles.modeBtn, !shadingBw && styles.modeBtnActive]}
              >
                <Text
                  style={[
                    type.labelTab,
                    { color: !shadingBw ? tokens.textStrong : tokens.textMuted },
                  ]}
                >
                  {t('studio.modeColor')}
                </Text>
              </Pressable>
              <Pressable
                testID="shading-mode-bw"
                accessibilityRole="tab"
                accessibilityState={{ selected: shadingBw }}
                onPress={() => setShadingBw(true)}
                style={[styles.modeBtn, shadingBw && styles.modeBtnActive]}
              >
                <Text
                  style={[
                    type.labelTab,
                    { color: shadingBw ? tokens.textStrong : tokens.textMuted },
                  ]}
                >
                  {t('studio.modeBw')}
                </Text>
              </Pressable>
            </View>
          )}
        </View>

        {studioTool === 'shading' && (
          <ShadingPanel
            landscape={landscape}
            bw={shadingBw}
            onChangeBw={setShadingBw}
            isWide={isWide}
            onApplied={onApplied}
          />
        )}
        {studioTool === 'values' && <ValuesPanel onApplied={onApplied} />}
        {studioTool === 'scene' && <ScenePanel onApplied={onApplied} />}
      </View>
    </ScrollView>
  );
}

/** Studio tab on phones */
export function StudioScreen() {
  const router = useRouter();
  const topInset = useTopInset();

  return (
    <View style={[styles.screen, { paddingTop: topInset }]}>
      <AppBar title={t('tab.studio')} />
      <StudioView layout="phone" onApplied={() => router.navigate('/')} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: tokens.bgApp,
  },
  scroll: {
    flex: 1,
    backgroundColor: tokens.bgApp,
  },
  content: {
    flexGrow: 1,
  },
  phonePad: {
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  widePad: {
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  column: {
    width: '100%',
    alignSelf: 'center',
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  subtabs: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: radius.md,
    backgroundColor: tokens.surfaceRaised,
  },
  subtabsWide: {
    flex: 1,
    maxWidth: 360,
  },
  subtab: {
    flex: 1,
    height: 34,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtabActive: {
    backgroundColor: tokens.surfaceSegmentOn,
  },
  modeToggle: {
    flexDirection: 'row',
    padding: 3,
    gap: 2,
    borderRadius: radius.sm,
    backgroundColor: tokens.surfaceRaised,
  },
  modeBtn: {
    height: 28,
    paddingHorizontal: 12,
    borderRadius: radius.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeBtnActive: {
    backgroundColor: tokens.surfaceSegmentOn,
  },
});
