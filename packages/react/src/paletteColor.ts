import { COLOR_HEX, isColorName, safeCssColor } from '@inkbrick/document';

export type PaletteTone = 'frame' | 'block' | 'cell' | 'color' | 'highlight' | 'border';

export function paletteColor(tone: PaletteTone, name: string): string {
  if (tone === 'frame' && isColorName(name)) return COLOR_HEX[name].text;
  if (tone === 'block') return paletteColor('highlight', name);
  const token =
    tone === 'border' ? (name === 'black' || name === 'white' ? 'cell-line' : 'color') : tone;
  return `var(--inkbrick-${token}-${name})`;
}

// Legacy inline highlights without an explicit alpha are rendered at 35%.
// Block fills and table backgrounds use the same HEX input at full opacity.
export function customPaletteColor(tone: PaletteTone, value: unknown) {
  const color = safeCssColor(value);
  return tone === 'highlight' && color && /^#[a-f0-9]{6}$/i.test(color) ? color + '59' : color;
}
