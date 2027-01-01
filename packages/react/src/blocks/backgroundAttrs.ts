import type { CSSProperties } from 'react';

import { blockBoxStyle, getBlockBackgroundColor, isHexColor } from '@inkbrick/document';

/** WCAG relative luminance. For a translucent fill the page supplies the base colour. */
function readableText(color: string, cell: boolean) {
  if (color.length === 9 && parseInt(color.slice(7), 16) < 128) return undefined;
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(color.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const light = luminance < 0.179;
  if (cell) return `var(--inkbrick-cell-text-${light ? 'light' : 'dark'})`;
  return light ? 'var(--inkbrick-color-white)' : 'var(--inkbrick-color-black)';
}

/**
 * Атрибуты фона блока. Имя из палитры отдаётся как `data-background="<имя>"` (оттенок задаёт тема), свой цвет — как
 * `data-background="custom"` (`"custom-alpha"` с прозрачностью) и переменная `--inkbrick-block-background`. В `style` попадает только `#rrggbb` / `#rrggbbaa`, прошедший
 * проверку схемы: ничего другого из документа туда не приходит.
 */
export function backgroundAttrs(block: {
  flavour?: string;
  props: Readonly<Record<string, unknown>>;
}): {
  'data-background'?: string;
  style?: CSSProperties;
} {
  const color = getBlockBackgroundColor(block);
  const cell = block.flavour === 'block:table-cell';

  const style = blockBoxStyle(block.props);
  if (color === undefined) return style ? { style } : {};

  return isHexColor(color)
    ? {
        'data-background': color.length === 9 ? 'custom-alpha' : 'custom',
        style: {
          ...style,
          '--inkbrick-block-background': color,
          [cell ? '--inkbrick-cell-text' : '--inkbrick-block-text']: readableText(color, cell),
        } as CSSProperties,
      }
    : { 'data-background': color, style };
}
