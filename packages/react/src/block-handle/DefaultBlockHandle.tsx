import { useEditor } from '../hooks/useEditor';
import { useEditorView } from '../hooks/useEditorView';
import { useT } from '../hooks/useT';
import { Icon } from '../icons/Icon';
import type { BlockHandleProps } from './types';

const HANDLE_WIDTH = 52;
/** Зазор между ручкой и блоком: ручка не ложится на рамку и элементы управления блока (картинки, кода, таблицы). */
const HANDLE_GAP = 20;
/** На сколько ручка может выйти за левый край корня редактора (на поле страницы). */
const OVERFLOW = 32;
/**
 * Узкий экран, таблица: компактная ручка ложилась бы на ручку первой строки и маркеры вставки слева от сетки. Она встаёт
 * над таблицей, выше ручек столбца.
 */
const TABLE_LIFT = 52;

export function DefaultBlockHandle({
  blockId,
  position,
  canAdd,
  dragging,
  menuOpen,
  onAdd,
  onOpenMenu,
  gripProps,
}: BlockHandleProps) {
  const t = useT();
  const editor = useEditor();
  const view = useEditorView();
  const root = view.getRoot();
  const outside =
    root && getComputedStyle(root).getPropertyValue('--inkbrick-handle-outside').trim() === '1';
  const rootLeft = root?.getBoundingClientRect().left ?? 0;
  const edge = outside ? 2 : Math.max(2, Math.round(rootLeft - OVERFLOW));
  const table = editor.store.getBlock(blockId)?.flavour === 'block:table';
  const parentId = editor.store.getBlock(blockId)?.parentId;
  const inColumn = !!parentId && editor.store.getBlock(parentId)?.flavour === 'block:column';
  const group = inColumn && editor.store.getBlock(parentId)?.parentId;
  const laterColumn = group && editor.store.getBlock(group)?.children[0] !== parentId;
  const left = (outside && !laterColumn ? rootLeft : position.x) - HANDLE_WIDTH - HANDLE_GAP;
  const compact = left < edge;
  const lifted = compact && table;

  return (
    <div
      className="inkbrick-block-handle"
      data-inkbrick-ui="block-handle"
      data-testid="block-handle"
      data-block={blockId}
      data-inkbrick-block-ui
      // Слева от текста нет места (узкий экран): ручка ложится поверх текста отдельной плашкой.
      data-compact={compact || undefined}
      data-column={inColumn || undefined}
      style={{
        left: Math.max(edge, left),
        top: lifted ? position.y - TABLE_LIFT : position.y,
        pointerEvents: dragging ? 'none' : undefined,
      }}
      // Не уводим фокус и выделение из редактора.
      onMouseDown={(event) => event.preventDefault()}
    >
      <button
        type="button"
        className="inkbrick-block-handle__button"
        data-inkbrick-part="button"
        aria-label={t('handle.add')}
        title={t('handle.add')}
        data-action="add"
        disabled={!canAdd}
        onClick={onAdd}
      >
        <Icon name="plus" />
      </button>
      <button
        type="button"
        className="inkbrick-block-handle__button inkbrick-block-handle__grip"
        data-inkbrick-part="grip"
        data-active={menuOpen || undefined}
        aria-label={t('handle.grip')}
        title={t('handle.grip')}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        data-action="grip"
        {...gripProps}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onOpenMenu();
          }
        }}
      >
        <Icon name="grip" />
      </button>
    </div>
  );
}
