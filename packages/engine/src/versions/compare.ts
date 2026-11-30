import type { BaseBlock, BlockId, DocumentSnapshot } from '@inkbrick/document';

/**
 * Одинаковое ли содержимое у двух блоков: всё, кроме служебных `meta` (кто и когда менял) и `version` (версия схемы, её
 * ставит сериализация). Блок, восстановленный из версии, получает новую `meta`, но с версией совпадает.
 */
export function sameBlock(a: BaseBlock | undefined, b: BaseBlock | undefined): boolean {
  if (!a || !b) return a === b;
  if (a === b) return true;

  const { meta: _a, version: _av, ...left } = a;
  const { meta: _b, version: _bv, ...right } = b;

  return equal(left, right);
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;

  if (Array.isArray(a)) {
    const other = b as unknown[];

    return a.length === other.length && a.every((value, index) => equal(value, other[index]));
  }

  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left).filter((key) => left[key] !== undefined);

  return (
    keys.length === Object.keys(right).filter((key) => right[key] !== undefined).length &&
    keys.every((key) => equal(left[key], right[key]))
  );
}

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
