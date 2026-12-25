import React from 'react';
import { type GestureResponderEvent, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, type IconComponent, IconButton } from './Button';
import { PaletteStrip } from './PaletteStrip';

import {
  CheckIcon,
  CopyIcon,
  ExportIcon,
  FileIcon,
  HarmonyIcon,
  ImageIcon,
  MoreIcon,
  SaveIcon,
} from '@/src/components/icons';
import { t } from '@/src/i18n';
import { paletteColors, paletteLabel, type SavedPalette } from '@/src/state/palettes';
import { colors, control, fonts, iconTone, radius, type } from '@/src/theme/tokens';
import { harmonyLabel, hslString, hsvString, inkOn, rgbString } from '@/src/utils/color';
import type { ColorHarmonyType } from '@/src/utils/colorUtils';

/** Section label: small caps, muted */
export function Overline({ children, style }: { children: string; style?: object }) {
  return <Text style={[styles.overline, style]}>{children}</Text>;
}

/** Image, Save and Export buttons at the right of the wide top bars */
export function WorkspaceActions({
  compact,
  saved,
  exportOpen,
  onImage,
  onSave,
  onExport,
}: {
  /** Image and Save as icons alone, for bars without room for their labels */
  compact?: boolean;
  saved: boolean;
  exportOpen: boolean;
  onImage: () => void;
  onSave: () => void;
  onExport: () => void;
}) {
  const labelProps = (label: string) =>
    compact
      ? {
          accessibilityLabel: label,
          hitSlop: (control.touch - control.md) / 2,
          style: styles.compactAction,
        }
      : { label };
  return (
    <>
      <Button
        testID="image-button"
        variant="ghost"
        icon={ImageIcon}
        {...labelProps(t('common.image'))}
        onPress={onImage}
      />
      <Button
        testID="save-button"
        variant={saved ? 'saved' : 'ghost'}
        icon={saved ? CheckIcon : SaveIcon}
        {...labelProps(saved ? t('common.saved') : t('common.save'))}
        disabled={saved}
        onPress={onSave}
      />
      <Button
        testID="share-button"
        variant="primary"
        icon={ExportIcon}
        label={t('common.export')}
        chevron
        accessibilityState={{ expanded: exportOpen }}
        onPress={onExport}
      />
    </>
  );
}

export function BaseColorSection({
  base,
  onCopy,
}: {
  base: string;
  onCopy: (value: string) => void;
}) {
  const fields = { HEX: base, RGB: rgbString(base), HSL: hslString(base), HSV: hsvString(base) };
  return (
    <View style={styles.baseSection}>
      <Overline>{t('section.baseColor')}</Overline>
      <View style={[styles.baseSwatch, { backgroundColor: base }]}>
        <Text style={[styles.baseHex, { color: inkOn(base) }]}>{base}</Text>
      </View>
      {Object.entries(fields).map(([label, value]) => (
        <CopyField key={label} label={label} value={value} onCopy={() => onCopy(value)} />
      ))}
    </View>
  );
}

/** Read-only value with a copy button (HEX, RGB, HSL, HSV) */
export function CopyField({
  label,
  value,
  onCopy,
}: {
  label: string;
  value: string;
  onCopy: () => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.fieldValue} selectable numberOfLines={1}>
        {value}
      </Text>
      <Pressable
        testID={`copy-${label.toLowerCase()}`}
        accessibilityRole="button"
        accessibilityLabel={t('copy.field', { label })}
        onPress={onCopy}
        style={({ pressed }) => [styles.copy, pressed && styles.copyPressed]}
      >
        <CopyIcon size={15} color={iconTone.muted} />
      </Pressable>
    </View>
  );
}

/** Full-width export button: format on the left, file extension on the right */
export function ExportOption({
  label,
  ext,
  onPress,
  icon: Icon = FileIcon,
}: {
  label: string;
  ext: string;
  onPress: () => void;
  icon?: IconComponent;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('export.to', { app: label })}
      onPress={onPress}
      style={({ pressed }) => [styles.option, pressed && styles.pressed]}
    >
      <Icon size={18} color={iconTone.strong} />
      <Text style={[type.labelButton, styles.optionLabel]}>{label}</Text>
      <Text style={styles.ext}>{ext}</Text>
    </Pressable>
  );
}

export function HarmonyRow({
  harmony,
  count,
  selected,
  onPress,
}: {
  harmony: ColorHarmonyType;
  count: number;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={`harmony-${harmony}`}
      accessibilityRole="tab"
      accessibilityLabel={harmonyLabel(harmony)}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        selected && styles.rowSelected,
        pressed && !selected && styles.rowPressed,
      ]}
    >
      <HarmonyIcon
        harmony={harmony}
        size={26}
        color={selected ? iconTone.onPrimary : iconTone.muted}
      />
      <Text
        style={[styles.rowLabel, { color: selected ? colors.textOnPrimary : colors.textSecondary }]}
      >
        {harmonyLabel(harmony)}
      </Text>
      <Text style={styles.count}>{count}</Text>
    </Pressable>
  );
}

export function SavedRow({
  palette,
  selected,
  onPress,
  onMore,
}: {
  palette: SavedPalette;
  selected: boolean;
  onPress: () => void;
  /** Opens the palette's actions (export, delete) */
  onMore: (e: GestureResponderEvent) => void;
}) {
  return (
    <View style={[styles.savedRow, selected && styles.rowSelected]}>
      <Pressable
        testID={`palette-${palette.name}`}
        accessibilityRole="button"
        accessibilityLabel={`${palette.name}, ${paletteLabel(palette)}`}
        onPress={onPress}
        style={({ pressed }) => [styles.savedMain, pressed && !selected && styles.rowPressed]}
      >
        <PaletteStrip
          colors={paletteColors(palette)}
          height={22}
          radius={radius.xs}
          style={styles.savedStrip}
        />
        <View style={styles.savedText}>
          <Text
            style={[
              styles.rowLabel,
              { color: selected ? colors.textOnPrimary : colors.textSecondary },
            ]}
            numberOfLines={1}
          >
            {palette.name}
          </Text>
          <Text style={styles.savedHarmony}>{paletteLabel(palette)}</Text>
        </View>
      </Pressable>
      <IconButton
        testID={`palette-more-${palette.name}`}
        icon={MoreIcon}
        tone="muted"
        iconSize={18}
        style={styles.moreButton}
        accessibilityLabel={t('palette.more', { name: palette.name })}
        onPress={onMore}
      />
    </View>
  );
}

/**
 * One palette color as a band the width of its column, with its hex: a tap copies HEX, a long
 * press or the ⋯ button offers the other formats. Stacked, the bands make the palette.
 */
export function PaletteBand({
  color,
  insetRight = 0,
  onPress,
  onMore,
}: {
  color: string;
  /** System bar the band runs under on the right; the ⋯ button stays clear of it */
  insetRight?: number;
  onPress: () => void;
  onMore: (e: GestureResponderEvent) => void;
}) {
  const ink = inkOn(color);
  return (
    <View style={[styles.band, { backgroundColor: color, paddingRight: 6 + insetRight }]}>
      <Pressable
        testID={`swatch-${color}`}
        accessibilityRole="button"
        accessibilityLabel={t('copy.color', { color })}
        accessibilityHint={t('copy.hint')}
        onPress={onPress}
        onLongPress={onMore}
        style={styles.bandMain}
      >
        <Text style={[styles.bandHex, { color: ink }]} numberOfLines={1}>
          {color}
        </Text>
      </Pressable>
      <Pressable
        testID={`swatch-more-${color}`}
        accessibilityRole="button"
        accessibilityLabel={t('copy.otherFormat', { color })}
        hitSlop={4}
        onPress={onMore}
        style={({ pressed }) => [styles.bandMore, pressed && styles.bandMorePressed]}
      >
        <MoreIcon size={18} color={ink} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  compactAction: { width: control.touch },
  baseSection: { gap: 6 },
  baseSwatch: {
    height: 72,
    borderRadius: radius.md,
    justifyContent: 'flex-end',
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 4,
  },
  baseHex: {
    fontFamily: fonts.monoSemibold,
    fontSize: 13,
  },
  overline: {
    ...type.overline,
    color: colors.textMuted,
  },
  field: {
    height: control.md,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 4,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.lineDefault,
    backgroundColor: colors.surfaceField,
  },
  fieldLabel: {
    width: 40,
    fontFamily: type.labelTab.fontFamily,
    fontSize: 10,
    letterSpacing: 0.6,
    color: colors.textMuted,
  },
  fieldValue: {
    ...type.monoSmall,
    flex: 1,
    color: colors.textPrimary,
  },
  copy: {
    width: 32,
    height: 32,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyPressed: {
    backgroundColor: colors.buttonSecondary,
  },
  option: {
    height: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: colors.buttonSecondary,
  },
  pressed: {
    opacity: 0.8,
  },
  optionLabel: {
    flex: 1,
    color: colors.textStrong,
  },
  ext: {
    ...type.monoSmall,
    color: colors.textMuted,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 9,
    paddingLeft: 10,
    paddingRight: 12,
    borderRadius: 10,
  },
  rowSelected: {
    backgroundColor: colors.surfaceSelected,
  },
  rowPressed: {
    backgroundColor: colors.surfaceHover,
  },
  rowLabel: {
    ...type.bodyDefault,
    fontSize: 14,
    lineHeight: 19,
    flex: 1,
  },
  count: {
    ...type.monoSmall,
    color: colors.textMuted,
  },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
  },
  savedMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingLeft: 10,
    paddingRight: 4,
    borderRadius: 10,
  },
  moreButton: {
    width: 32,
    height: 32,
    borderRadius: 8,
    marginRight: 4,
  },
  savedStrip: {
    width: 58,
  },
  savedText: {
    flex: 1,
  },
  savedHarmony: {
    fontFamily: type.caption.fontFamily,
    fontSize: 11,
    lineHeight: 14,
    color: colors.textMuted,
  },
  band: {
    flexGrow: 1,
    minHeight: control.md,
    flexDirection: 'row',
    alignItems: 'center',
  },
  bandMain: {
    flex: 1,
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingLeft: 18,
  },
  bandHex: {
    fontFamily: fonts.monoSemibold,
    fontSize: 13,
    lineHeight: 18,
  },
  bandMore: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bandMorePressed: {
    backgroundColor: 'rgba(0, 0, 0, 0.14)',
  },
});
