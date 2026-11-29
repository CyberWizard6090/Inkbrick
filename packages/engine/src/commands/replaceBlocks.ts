import type { BaseBlock, BlockId } from '@inkbrick/document';
import { DeleteBlockChange, SetBlockChange } from '@inkbrick/store';

import type { CommandContext } from './Command';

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

/**
 * Приводит документ правки к блокам `target`: удаляет блоки, которых там нет, и записывает те, что отличаются (без
 * `meta` и `version`). Возвращает, сколько блоков изменено. Общая часть `restoreDocument` и `replaceDocument`.
 */
export function replaceBlocks(
  { engine, transaction }: CommandContext,
  target: Readonly<Record<BlockId, BaseBlock>>,
): number {
  let changed = 0;

  for (const id of Object.keys(engine.store.document.dump())) {
    if (id in target) continue;

    transaction.apply(new DeleteBlockChange(id));
    changed++;
  }

  for (const [id, block] of Object.entries(target)) {
    if (sameBlock(transaction.getBlock(id), block)) continue;

    transaction.apply(new SetBlockChange(structuredClone(block)));
    changed++;
  }

  return changed;
}
