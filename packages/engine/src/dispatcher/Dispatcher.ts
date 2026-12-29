import type { Transaction } from '@inkbrick/store';
import { report } from '../report';

import type { AnyCommand } from '../commands/Command';
import type { Engine } from '../editor/Engine';
import { assertPinned, PinnedBlockError, type AfterCommand } from './afterCommand';
import { DEFAULT_GUARDS, type CommandGuard } from './guards';
import { caretBefore, hasExplicitMergeKey, isCaret, mergeKeyOf } from './history';
import type {
  CaretResult,
  CommandName,
  CommandPayload,
  CommandResult,
  EditorIntent,
} from './Intents';

export { PinnedBlockError } from './afterCommand';

/** Выполненная команда (`Editor.subscribeCommands`). */
export interface CommandEvent {
  readonly context?: Transaction['context'];
  readonly type: string;
  readonly payload: unknown;
  readonly result: unknown;
}

interface BatchState {
  transaction: Transaction;
  /** Выполненные в batch команды: о них сообщается после записи всей транзакции. */
  executed: CommandEvent[];
  before?: CaretResult;
  after?: CaretResult;
}

/**
 * Выполняет команды: находит команду в реестре, проверяет общие правила редактора (`CommandGuard`) и её собственное
 * `canExecute`, выполняет в транзакции с записью в историю, затем — обработка после команды (`AfterCommand`). Сами
 * правила живут отдельно (`guards.ts`, `afterCommand.ts`, сведения для истории — `history.ts`); диспетчер их
 * координирует.
 */
export class Dispatcher {
  private readonly registry = new Map<string, AnyCommand>();

  get commands(): ReadonlyMap<string, AnyCommand> {
    return this.registry;
  }

  private readonly guards: CommandGuard[] = [...DEFAULT_GUARDS];

  // Сначала нормализация документа (правила возможностей и общие), затем обработка возможностей, последней — проверка
  // закреплённого блока на итоговом дереве.
  private readonly afterCommand: AfterCommand[] = [
    (engine, transaction, since) => engine.normalizer.normalizeChanged(engine, transaction, since),
    assertPinned,
  ];

  private batchState: BatchState | null = null;
  get inBatch(): boolean {
    return !!this.batchState;
  }

  constructor(private readonly engine: Engine) {}

  register(command: AnyCommand): void {
    this.registry.set(command.type, command);
  }

  unregister(type: string): void {
    this.registry.delete(type);
  }

  has(type: string): boolean {
    return this.registry.has(type);
  }

  /** Добавляет общее правило перед каждой командой; возвращает функцию, которая его снимает. */
  addGuard(guard: CommandGuard): () => void {
    return addTo(this.guards, guard);
  }

  /** Добавляет обработку после каждой выполненной команды (перед проверкой закреплённого блока); снимается вызовом. */
  addAfterCommand(hook: AfterCommand): () => void {
    return addTo(this.afterCommand, hook, -1);
  }

  dispatch<I extends EditorIntent>(intent: I): CommandResult<I['type']> | undefined {
    return this.execute(intent.type, intent.payload as never) as
      CommandResult<I['type']> | undefined;
  }

  /** Выполняет команду из `CommandMap`: данные проверены, результат типизирован (`undefined` — не выполнена). */
  execute<K extends CommandName>(type: K, payload: CommandPayload<K>): CommandResult<K> | undefined;
  /** Команда, которой нет в `CommandMap` (своя, не объявленная): данные и результат не проверяются. */
  execute<T extends string>(type: T extends CommandName ? never : T, payload?: unknown): unknown;
  execute(type: string, payload?: unknown): unknown {
    const command = this.registry.get(type);

    if (!command) {
      throw new Error(`Unknown command "${type}"`);
    }

    // Внутри batch() все команды делят одну транзакцию и один шаг истории.
    const run = () => this.run(command, type, payload)?.value;
    if (this.batchState) return run();
    try {
      return this.batch(run, {
        mergeKey: mergeKeyOf(type, payload),
        automatic: !hasExplicitMergeKey(payload),
        before: caretBefore(type, payload),
      });
    } catch (error) {
      if (error instanceof PinnedBlockError) return undefined;

      throw error;
    }
  }

  /**
   * Проверяет, выполнится ли команда, не меняя документ (для подсветки допустимых целей перетаскивания,
   * доступности пунктов меню). Блоки неизвестного типа и недопустимые цели дают false.
   */
  can<K extends CommandName>(type: K, payload: CommandPayload<K>): boolean;
  can<T extends string>(type: T extends CommandName ? never : T, payload?: unknown): boolean;
  can(type: string, payload?: unknown): boolean {
    const command = this.registry.get(type);

    if (!command) return false;

    const transaction = this.engine.store.createTransaction();

    try {
      return this.accepts(command, type, payload, transaction);
    } finally {
      transaction.rollback();
    }
  }

  /**
   * Выполняет несколько команд как одно действие: одна транзакция, один шаг undo,
   * один рендер. При ошибке откатывается всё.
   */
  batch<T>(
    fn: () => T,
    options: {
      mergeKey?: string;
      context?: Transaction['context'];
      automatic?: boolean;
      before?: CaretResult;
    } = {},
  ): T {
    if (this.batchState) return fn();

    let state: BatchState | undefined;

    const result = this.engine.store.transact(
      (transaction) => {
        transaction.context = options.context;
        state = { transaction, executed: [], before: options.before };
        this.batchState = state;

        try {
          return fn();
        } finally {
          this.batchState = null;
        }
      },
      {
        mergeKey: options.mergeKey,
        mergeWindowMs: options.automatic || options.mergeKey === undefined ? undefined : Infinity,
        describe: () => ({ before: state?.before, after: state?.after, context: options.context }),
      },
    );

    if (state) this.notify(state.executed);

    return result;
  }

  private readonly listeners = new Set<(event: CommandEvent) => void>();

  /** Подписка на выполненные команды, после записи транзакции (см. `Editor.subscribeCommands`). */
  subscribe(listener: (event: CommandEvent) => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(events: readonly CommandEvent[]): void {
    for (const event of events) {
      for (const listener of [...this.listeners]) {
        try {
          listener(event);
        } catch (error) {
          // Ошибка подписчика не отменяет выполненную команду и не мешает остальным; видна как необработанная.
          report(error);
        }
      }
    }
  }

  getBatchChangeSet() {
    if (!this.batchState) throw new Error('Expected an active batch');
    return this.batchState.transaction.getChangeSet();
  }

  /** A void command can succeed. Distinguish it from rejection without installing global hooks. */
  executeInBatch(type: string, payload: unknown) {
    const state = this.batchState;
    if (!state) throw new Error('Expected an active batch');
    const command = this.registry.get(type);
    if (!command) return undefined;
    const since = state.transaction.getChanges().length;
    const outcome = this.run(command, type, payload);
    if (!outcome) return undefined;
    return {
      value: outcome.value,
      affected: [...state.transaction.getChangedBlocksSince(since)],
    };
  }

  private run(command: AnyCommand, type: string, payload: unknown) {
    const state = this.batchState!;
    const { transaction } = state;
    if (!this.accepts(command, type, payload, transaction)) return undefined;

    const since = transaction.getChanges().length;
    const result = command.execute({ engine: this.engine, transaction }, payload);

    for (const hook of this.afterCommand) hook(this.engine, transaction, since);

    state.executed.push({ type, payload, result, context: transaction.context });
    if (result !== undefined) state.before ??= caretBefore(type, payload);
    if (isCaret(result)) state.after = result;
    return { value: result };
  }

  private accepts(
    command: AnyCommand,
    type: string,
    payload: unknown,
    transaction: Transaction,
  ): boolean {
    const { engine } = this;

    return (
      this.guards.every((guard) => guard({ engine, transaction, type, payload })) &&
      command.canExecute({ engine, transaction }, payload)
    );
  }
}

/** Индекс для splice, в том числе -1 перед последней проверкой. */
function addTo<T>(list: T[], item: T, at = list.length): () => void {
  list.splice(at, 0, item);

  return () => {
    const index = list.indexOf(item);

    if (index !== -1) list.splice(index, 1);
  };
}
