import type { Document } from '@inkbrick/document';

import type { Command } from './Command';
import { replaceBlocks } from './replaceBlocks';

export interface ReplaceDocumentPayload {
  /**
   * Новое состояние документа (тот же корень). Блоки берутся как есть, без проверки схемой: документ должен быть
   * собран из проверенных данных (`mergeMarkdown`, `fromMarkdown`, `deserializeDocument`). Для снимка из хранилища —
   * `restoreDocument`.
   */
  readonly document: Document;
}

export interface ReplaceDocumentResult {
  /** Сколько блоков добавлено, изменено или удалено. */
  readonly changed: number;
}

/**
 * Заменяет документ редактора другим одной правкой (её можно отменить): меняются только блоки, которые отличаются.
 * Как и у любой команды — проверки только для чтения и закреплённых блоков, нормализация. Документ с другим корнем
 * отклоняется. Не встроена: её регистрирует тот, кому она нужна (`editor.dispatcher.register(ReplaceDocumentCommand)`),
 * например режим исходного Markdown.
 */
export const ReplaceDocumentCommand: Command<ReplaceDocumentPayload, ReplaceDocumentResult> = {
  type: 'replaceDocument',

  canExecute({ engine }, payload) {
    return !!payload?.document && payload.document.rootId === engine.store.document.rootId;
  },

  execute(context, { document }) {
    const { engine, transaction } = context;
    const revision = engine.markdown?.revision(engine.store.document, document);
    const changed = replaceBlocks(context, document.dump());
    if (revision && changed) transaction.apply(revision);
    return { changed };
  },
};
