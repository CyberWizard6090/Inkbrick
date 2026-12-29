import type { BaseBlock, BlockId } from '@inkbrick/document';

import type { DocumentWriter } from '../writer';
import type { Change } from '../changes';

type TransactionState = 'open' | 'committed' | 'rolledBack';

/**
 * Группа изменений, применяемых атомарно. Все записи в документ идут только
 * через `apply(change)`, поэтому store точно знает, какие блоки изменились.
 */
export class Transaction {
  declare context?: import('../OperationContext').OperationContext;
  private readonly changes: Change[] = [];

  /** Существовал ли блок до первой записи этой транзакции. */
  private readonly changedBlocks = new Map<BlockId, boolean>();

  private state: TransactionState = 'open';

  constructor(
    private readonly writer: DocumentWriter,
    private readonly onCommit: (transaction: Transaction) => void,
  ) {}

  apply(change: Change): void {
    this.assertOpen('apply a change to');

    // Изменение, упавшее на полпути, откатывается целиком (см. `DocumentWriter.atomically`): в `changes` оно не
    // попадает, и `rollback()` транзакции не должен ничего о нём знать.
    const before = this.writer.atomically(() => change.apply(this.writer));

    this.changes.push(change);

    for (const id of change.getAffectedBlocks()) {
      if (!this.changedBlocks.has(id)) {
        const previous = before.has(id) ? before.get(id) : this.writer.getBlock(id);
        this.changedBlocks.set(id, previous !== undefined);
      }
    }
  }

  getBlock(id: BlockId): BaseBlock | undefined {
    return this.writer.getBlock(id);
  }

  getChanges(): readonly Change[] {
    return this.changes;
  }

  getChangedBlocks(): readonly BlockId[] {
    return [...this.changedBlocks.keys()];
  }

  /** Итог пакета без временных блоков, созданных и удалённых в нём же. */
  getChangeSet() {
    this.assertOpen('inspect');
    const created: BlockId[] = [];
    const updated: BlockId[] = [];
    const removed: BlockId[] = [];
    for (const [id, existed] of this.changedBlocks) {
      if (this.writer.getBlock(id)) (existed ? updated : created).push(id);
      else if (existed) removed.push(id);
    }
    return { created, updated, removed };
  }

  /**
   * Блоки, затронутые изменениями начиная с `mark` (номер изменения, `getChanges().length` в нужный момент). Так шаг
   * внутри большой транзакции (одна команда пакета) узнаёт только свои изменения, не перебирая все предыдущие.
   */
  getChangedBlocksSince(mark: number): readonly BlockId[] {
    if (mark <= 0) return this.getChangedBlocks();

    const ids = new Set<BlockId>();

    for (let i = mark; i < this.changes.length; i++) {
      for (const id of this.changes[i].getAffectedBlocks()) ids.add(id);
    }

    return [...ids];
  }

  get isEmpty(): boolean {
    return this.changes.length === 0;
  }

  /**
   * Закрывает транзакцию: изменения остаются применёнными, store записывает историю и уведомляет подписчиков.
   * После коммита откат невозможен; ошибки подписчиков сюда не доходят (их изолирует store).
   */
  commit(): void {
    this.assertOpen('commit');

    this.state = 'committed';

    this.onCommit(this);
  }

  rollback(): void {
    this.assertOpen('roll back');

    this.state = 'rolledBack';

    for (let i = this.changes.length - 1; i >= 0; i--) {
      this.changes[i].revert(this.writer);
    }

    this.changes.length = 0;
    this.changedBlocks.clear();
  }

  private assertOpen(action: string): void {
    if (this.state !== 'open') {
      throw new Error(`Cannot ${action} a ${this.state} transaction`);
    }
  }
}
