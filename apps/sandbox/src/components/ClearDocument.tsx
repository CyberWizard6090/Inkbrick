import { alignProps, getBlockAlign, getBlockBackgroundColor } from '@inkbrick/document';
import { useSandboxI18n } from '../i18n';
import { useEditor, useReadOnly } from '@inkbrick/react';

import { useSource } from './SourceMode';
export function ClearDocument() {
  const { active } = useSource();

  const editor = useEditor();
  const readOnly = useReadOnly();
  const { t: label } = useSandboxI18n();
  const clear = () => {
    if (readOnly || active) return;
    editor.sealHistory();
    editor.store.transact((tx) => {
      const stack = [editor.document.rootId];
      const marks = {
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
      while (stack.length) {
        const id = stack.pop()!;
        const block = tx.getBlock(id);
        if (!block) continue;
        stack.push(...block.children);
        const align = getBlockAlign(block);
        const painted = getBlockBackgroundColor(block);
        const styled = block.content.some((op) =>
          Object.keys(op.attributes ?? {}).some((key) => Object.hasOwn(marks, key)),
        );
        if (
          !styled &&
          !painted &&
          block.props.lineHeight === undefined &&
          block.props.box === undefined &&
          block.props.spaceBefore === undefined &&
          block.props.columnGap === undefined &&
          (!align || align === 'left')
        )
          continue;
        const props = { ...block.props, ...(align && alignProps(block.flavour, 'left')) };
        if (painted) delete props.background;
        for (const key of ['box', 'spaceBefore', 'columnGap']) Reflect.deleteProperty(props, key);
        if ('lineHeight' in props) delete props.lineHeight;
        const inline = editor.engine.inline;
        editor.engine.block.update(tx, id, (current) => ({
          ...current,
          props,
          content: styled
            ? inline.format(block.content, 0, inline.length(block.content), marks)
            : block.content,
        }));
      }
    });
    editor.sealHistory();
  };
  return (
    <button type="button" data-testid="clear-styles" disabled={active || readOnly} onClick={clear}>
      {label('nav.clear')}
    </button>
  );
}
