import type { BaseBlock, BlockId, DocumentSnapshot } from '@inkbrick/document';

import { sameBlock } from '../commands/replaceBlocks';

export { sameBlock };

/** Отличия между двумя состояниями документа по блокам. */
export interface SnapshotDiff {
  /** Блоки, которых не было в `from`. */
  readonly added: readonly BlockId[];
  /** Блоки из `from`, которых нет в `to`. */
  readonly removed: readonly BlockId[];
  /** Блоки, которые есть в обоих, но с другим текстом, свойствами, типом или местом (родителем). */
  readonly changed: readonly BlockId[];
  /**
   * Блоки, у которых изменился только список детей: внутрь добавили, убрали или переставили блоки (заметка, колонка,
   * таблица). Сами они не правились, поэтому отдельно от `changed`.
   */
  readonly reordered: readonly BlockId[];
}

type Blocks = DocumentSnapshot['blocks'];

/**
 * Что изменилось от `from` к `to` (например, от предыдущей версии к выбранной): добавленные, удалённые и изменённые блоки и
 * блоки, у которых поменялся только список детей. Служебные `meta` и `version` не считаются.
 */
export function compareSnapshots(
  from: DocumentSnapshot | null,
  to: DocumentSnapshot,
): SnapshotDiff {
  const before: Blocks = from?.blocks ?? {};
  const after: Blocks = to.blocks;
  const added: BlockId[] = [];
  const removed: BlockId[] = [];
  const changed: BlockId[] = [];
  const reordered: BlockId[] = [];

  for (const id of Object.keys(after)) {
    const a = before[id] as BaseBlock | undefined;
    const b = after[id] as BaseBlock;

    if (!a) added.push(id);
    else if (sameBlock(a, b)) continue;
    else if (sameBlock({ ...a, children: b.children }, b)) reordered.push(id);
    else changed.push(id);
  }

  for (const id of Object.keys(before)) if (!(id in after)) removed.push(id);

  return { added, removed, changed, reordered };
}
