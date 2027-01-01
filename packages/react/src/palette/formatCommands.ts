import { flushSync } from 'react-dom';
import { ALIGNMENTS } from '@inkbrick/document';
import { isFormattable } from '@inkbrick/view';
import { alignCells, clearCellsFormat } from '../table/cellFormatting';
import { pickedCells } from '../table/paletteCommands';
import { ALIGN_ICONS } from '../toolbar/formats';
import { setAlignInSelection } from '../toolbar/rich';
import type { PaletteCommand, PaletteContext } from './types';
const textRange = (ctx: PaletteContext) =>
  !ctx.readOnly &&
  ctx.selection &&
  !ctx.selection.collapsed &&
  isFormattable(ctx.editor, ctx.selection)
    ? ctx.selection
    : null;

export function formatCommands(): PaletteCommand[] {
  return [
    ...ALIGNMENTS.map((align): PaletteCommand => ({
      id: `align.${align}`,
      tool: { group: 'align', icon: ALIGN_ICONS[align], pressed: (f) => f.align === align },
      visible: ({ editor }) => !editor.markdown,
      title: (t) => t(`toolbar.align.${align}.label`),
      group: (t) => t('palette.group.format'),
      shortcut: {
        left: 'Mod-Shift-L',
        center: 'Mod-Shift-E',
        right: 'Mod-Shift-R',
        justify: 'Mod-Shift-J',
      }[align],
      when: (context) => {
        if (pickedCells(context)) return align !== 'justify';
        const range = context.readOnly ? null : context.selection;
        return !!range && context.editor.can('setAlign', { from: range.from, to: range.to, align });
      },
      run: (context) => {
        const picked = pickedCells(context);

        if (picked) alignCells(context.editor, picked, align);
        else if (context.selection)
          setAlignInSelection(context.editor, context.view, context.selection, align);
      },
    })),
    {
      id: 'format.clear',
      tool: { group: 'text', icon: 'x' },
      title: (t) => t('toolbar.clear.label'),
      group: (t) => t('palette.group.format'),
      when: (context) => !!pickedCells(context) || !!textRange(context),
      run: (context) => {
        const picked = pickedCells(context);

        if (picked) return clearCellsFormat(context.editor, picked);
        const range = textRange(context);
        if (!range) return;
        const { from, to } = range;
        const attributes = {
          bold: undefined,
          italic: undefined,
          underline: undefined,
          strike: undefined,
          code: undefined,
          color: undefined,
          backgroundColor: undefined,
          fontFamily: undefined,
          fontSize: undefined,
        };
        context.editor.sealHistory();
        flushSync(() =>
          context.editor.dispatch({
            type: 'setInlineAttributes',
            payload: { from, to, attributes },
          }),
        );
        context.editor.sealHistory();
        context.view.placeSelection(from, to);
      },
    },
  ];
}
