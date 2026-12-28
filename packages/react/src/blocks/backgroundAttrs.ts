import type { CSSProperties } from 'react';

import { blockBoxStyle, getBlockBackgroundColor, isHexColor } from '@inkbrick/document';

/**
 * Атрибуты фона блока. Имя из палитры отдаётся как `data-background="<имя>"` (оттенок задаёт тема), свой цвет — как
 * `data-background="custom"` (`"custom-alpha"` с прозрачностью) и переменная `--inkbrick-block-background`. В `style` попадает только `#rrggbb` / `#rrggbbaa`, прошедший
 * проверку схемы: ничего другого из документа туда не приходит.
 */
export function backgroundAttrs(block: { props: Readonly<Record<string, unknown>> }): {
  'data-background'?: string;
  style?: CSSProperties;
} {
  const color = getBlockBackgroundColor(block);

  const style = blockBoxStyle(block.props);
  if (color === undefined) return style ? { style } : {};

  return isHexColor(color)
    ? {
        // `#rrggbbaa` (прозрачность выбрана) рисуется как есть, `#rrggbb` — разбавленным, чтобы текст читался.
        'data-background': color.length === 9 ? 'custom-alpha' : 'custom',
        style: { ...style, '--inkbrick-block-background': color } as CSSProperties,
      }
    : { 'data-background': color, style };
}
