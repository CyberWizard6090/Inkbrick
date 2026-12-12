import type { BlockProps } from '@inkbrick/document';
import type { CommandEvent } from '@inkbrick/engine';
import type { MessageKey } from '../i18n/en';

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

/** Пункт slash-меню, название которого — имя типа блока (`Heading 2`, `To-do list`). */
function typeItem(flavour: string, props: BlockProps | undefined): string | null {
  switch (flavour) {
    case 'block:paragraph':
      return 'text';
    case 'block:heading': {
      const level = Number(props?.level ?? 1);

      return level >= 1 && level <= 6 ? `heading-${level}` : 'heading-1';
    }
    case 'block:list':
      return props?.type === 'ordered'
        ? 'numbered-list'
        : props?.type === 'todo'
          ? 'todo-list'
          : 'bullet-list';
    case 'block:columns':
      return 'columns2';
    default: {
      const name = flavour.replace(/^block:/, '');

      return /^[a-z-]+$/.test(name) ? name : null;
    }
  }
}

/** Имя типа блока на языке интерфейса; `null`, если для типа нет названия (свой блок). */
export function blockTypeName(
  t: Translate,
  flavour: string,
  props: BlockProps | undefined,
): string | null {
  const item = typeItem(flavour, props);

  if (!item) return null;

  const key = `slash.item.${item}.title` as MessageKey;
  const name = t(key);

  // Перевод не найден — переводчик вернул сам ключ: такого названия нет.
  return name === key ? null : name;
}

const count = (payload: unknown) => {
  const ids = (payload as { ids?: readonly unknown[] } | undefined)?.ids;

  return Array.isArray(ids) ? ids.length : 1;
};

/**
 * Фраза для программы чтения с экрана о выполненной команде, или `null`, если команда говорит сама за себя (ввод текста,
 * форматирование видно в панели) или о ней нечего сказать.
 */
export function describeCommand({ type, payload }: CommandEvent, t: Translate): string | null {
  const data = payload as { flavour?: string; props?: BlockProps; direction?: number } | undefined;

  switch (type) {
    case 'moveBlocks':
      return t(data?.direction === -1 ? 'announce.movedUp' : 'announce.movedDown', {
        count: count(payload),
      });
    case 'moveBlock':
      return t('announce.moved');
    case 'moveBlockToSide':
      return t('announce.movedToColumn');
    case 'delete-blocks':
      return t('announce.deleted', { count: count(payload) });
    case 'duplicateBlock':
    case 'duplicateBlocks':
      return t('announce.duplicated', { count: count(payload) });
    case 'convertBlock':
    case 'convertBlocks':
    case 'morphBlock': {
      const name = data?.flavour ? blockTypeName(t, data.flavour, data.props) : null;

      return name ? t('announce.converted', { type: name }) : null;
    }
    case 'insertBlock': {
      const name = data?.flavour ? blockTypeName(t, data.flavour, data.props) : null;

      return name ? t('announce.inserted', { type: name }) : null;
    }
    case 'indentBlock':
      return t('announce.indented');
    case 'outdentBlock':
      return t('announce.outdented');
    case 'pasteFragment':
      return t('announce.pasted');
    case 'insertTableRow':
      return t('announce.rowInserted');
    case 'deleteTableRow':
      return t('announce.rowDeleted');
    case 'insertTableColumn':
      return t('announce.columnInserted');
    case 'deleteTableColumn':
      return t('announce.columnDeleted');
    case 'moveTableRow':
      return t('announce.rowMoved');
    case 'moveTableColumn':
      return t('announce.columnMoved');
    case 'sortTableRows':
      return t('announce.sorted');
    case 'mergeTableCells':
      return t('announce.merged');
    case 'splitTableCell':
      return t('announce.split');
    case 'restoreDocument':
    case 'replaceDocument':
      return t('announce.replaced');
    default:
      return null;
  }
}
