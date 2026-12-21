import React from 'react';

import { StudioIcon } from '@/src/components/icons';
import { BottomSheet, SheetAction } from '@/src/components/ui';
import { useCopy } from '@/src/hooks/usePaletteActions';
import { t } from '@/src/i18n';
import { hslString, hsvString, rgbString } from '@/src/utils/color';

const FORMATS: { format: string; text: (hex: string) => string }[] = [
  { format: 'HEX', text: (hex) => hex },
  { format: 'RGB', text: rgbString },
  { format: 'HSL', text: hslString },
  { format: 'HSV', text: hsvString },
];

type CopyActionsProps = {
  color: string;
  compact?: boolean;
  onCopy: (text: string) => void;
  onShade?: (color: string) => void;
};

/** One action per format to copy a color as text: HEX, RGB, HSL and HSV */
export function CopyActions({ color, compact, onCopy, onShade }: CopyActionsProps) {
  return (
    <>
      {FORMATS.map(({ format, text }) => (
        <SheetAction
          key={format}
          compact={compact}
          label={t('copy.as', { format })}
          ext={text(color)}
          onPress={() => onCopy(text(color))}
        />
      ))}
      {onShade && (
        <SheetAction
          testID="shade-this-color"
          compact={compact}
          icon={StudioIcon}
          label={t('studio.shadeThis')}
          ext={t('studio.tonesShort', { count: 9 })}
          onPress={() => onShade(color)}
        />
      )}
    </>
  );
}

type CopySheetProps = {
  /** The color to copy; null keeps the sheet closed */
  color: string | null;
  onClose: () => void;
  onShade?: (color: string) => void;
};

/** Sheet that copies a color in the format the person picks */
export function CopySheet({ color, onClose, onShade }: CopySheetProps) {
  const copy = useCopy();
  const onCopy = (text: string) => {
    onClose();
    copy(text);
  };
  const handleShade = onShade
    ? (hex: string) => {
        onClose();
        onShade(hex);
      }
    : undefined;

  return (
    <BottomSheet
      testID="copy-sheet"
      visible={color !== null}
      onClose={onClose}
      title={color ?? undefined}
      subtitle={t('copy.title')}
    >
      {color && <CopyActions color={color} onCopy={onCopy} onShade={handleShade} />}
      <SheetAction label={t('common.cancel')} tone="cancel" onPress={onClose} />
    </BottomSheet>
  );
}
