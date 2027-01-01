import type { TextAttributes } from '../model/InlineNode';

export const FONT_FAMILIES = [
  'Arial',
  'Calibri',
  'Cambria',
  'Georgia',
  'Inter',
  'Tahoma',
  'Times New Roman',
  'Trebuchet MS',
  'Verdana',
  'Courier New',
] as const;
export const isFontFamily = (name: unknown): name is (typeof FONT_FAMILIES)[number] =>
  typeof name === 'string' && FONT_FAMILIES.some((f) => f === name);
export const isFontSize = (value: unknown): value is string =>
  typeof value === 'string' && /^(?:[6-9]|[1-9]\d|1[01]\d|120)$/.test(value);
export function fontStyles({ fontFamily, fontSize }: TextAttributes) {
  const styles: string[] = [];
  if (isFontFamily(fontFamily)) styles.push('font-family:' + fontFamily);
  if (isFontSize(fontSize))
    styles.push('font-size:' + fontSize + 'pt', 'line-height:var(--inkbrick-leading,1.2)');
  return styles;
}
