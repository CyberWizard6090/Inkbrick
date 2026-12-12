import {
  deserializeDocument,
  type BaseBlock,
  type BlockId,
  type DocumentSnapshot,
  type SchemaRegistry,
} from '@inkbrick/document';
import type { Command, CommandContext } from './Command';
import { replaceBlocks } from './replaceBlocks';

export interface RestoreDocumentPayload {
  /** Состояние документа, к которому вернуться (`editor.serialize()`, сохранённая версия). */
  readonly snapshot: DocumentSnapshot;
}

export interface RestoreDocumentResult {
  /** Сколько блоков добавлено, изменено или удалено. */
  readonly changed: number;
}

// Снимок разбирается один раз на проверку и выполнение команды (`can` → `dispatch`).
const parsed = new WeakMap<
  DocumentSnapshot,
  { readonly schema: SchemaRegistry; readonly blocks: Record<BlockId, BaseBlock> | null }
>();

/** Блоки снимка после миграции и проверки; `null` — снимок негоден или от другого документа (другой корень). */
function blocksOf(
  { engine }: CommandContext,
  snapshot: DocumentSnapshot,
): Record<BlockId, BaseBlock> | null {
  const cached = parsed.get(snapshot);

  if (cached && cached.schema === engine.schema) return cached.blocks;

  let blocks: Record<BlockId, BaseBlock> | null = null;

  try {
    const document = deserializeDocument(snapshot, { schema: engine.schema });

    if (document.rootId === engine.store.document.rootId) blocks = document.dump();
  } catch {
    blocks = null;
  }

  if (typeof snapshot === 'object' && snapshot !== null) {
    parsed.set(snapshot, { schema: engine.schema, blocks });
  }

  return blocks;
}

/**
 * Возвращает документ к состоянию из снимка (восстановление версии) одной правкой: её можно отменить, она проходит те же
 * проверки, что и любая команда (только для чтения, закреплённый блок), и нормализацию. Меняются только блоки, которые
 * отличаются от снимка. Снимок другого документа (другой корень) или негодный снимок отклоняются.
 */
export const RestoreDocumentCommand: Command<RestoreDocumentPayload, RestoreDocumentResult> = {
  type: 'restoreDocument',

  canExecute(context, payload) {
    return !!payload && blocksOf(context, payload.snapshot) !== null;
  },

  execute(context, { snapshot }) {
    return { changed: replaceBlocks(context, blocksOf(context, snapshot)!) };
  },
};
