import { createId, type DocumentSnapshot } from '@inkbrick/document';

import { RestoreDocumentCommand } from '../commands/RestoreDocumentCommand';
import type { Editor } from '../editor/Editor';
import { compareSnapshots, type SnapshotDiff } from './compare';

type Awaitable<T> = T | Promise<T>;

/** Сведения о версии без самого снимка: их показывает список версий. */
export interface VersionInfo {
  readonly id: string;
  /** Когда сохранена (мс, `Date.now()`). */
  readonly createdAt: number;
  /** Название, которое дал человек; у автоснимка его нет. */
  readonly label?: string;
  /** Автоснимок (`true`) или версия, сохранённая вручную. */
  readonly auto: boolean;
}

/**
 * Где лежат версии. Приложение передаёт своё хранилище (IndexedDB, сервер); без него версии живут в памяти до
 * перезагрузки страницы (`memoryVersionStorage`). Методы могут быть синхронными или возвращать Promise.
 */
export interface VersionStorage {
  /** Все версии документа (порядок не важен). */
  list(): Awaitable<readonly VersionInfo[]>;
  /** Снимок версии; `undefined` — такой нет. */
  load(id: string): Awaitable<DocumentSnapshot | undefined>;
  /** Сохраняет версию; версия с тем же `id` заменяется (так переименовывают). */
  save(info: VersionInfo, snapshot: DocumentSnapshot): Awaitable<void>;
  remove(id: string): Awaitable<void>;
}

/** Версии в памяти: пропадают с перезагрузкой страницы. Для тестов и приложений без своего хранилища. */
export function memoryVersionStorage(): VersionStorage {
  const versions = new Map<string, { info: VersionInfo; snapshot: DocumentSnapshot }>();

  return {
    list: () => [...versions.values()].map(({ info }) => info),
    load: (id) => versions.get(id)?.snapshot,
    save: (info, snapshot) => {
      versions.set(info.id, { info, snapshot });
    },
    remove: (id) => {
      versions.delete(id);
    },
  };
}

export interface AutoSaveOptions {
  /** Как часто снимать автоснимок, пока документ правят (мс). По умолчанию 5 минут. */
  readonly intervalMs?: number;
  /** Сколько последних автоснимков хранить; старые удаляются. Версии, сохранённые вручную, не удаляются. По умолчанию 50. */
  readonly keep?: number;
}

export interface VersionHistoryOptions {
  /** Хранилище версий; по умолчанию в памяти. */
  readonly storage?: VersionStorage;
  /** Автоснимки во время правки; `false` — только версии, сохранённые вручную. По умолчанию включены. */
  readonly autoSave?: false | AutoSaveOptions;
  /** Часы (для тестов). */
  readonly now?: () => number;
  /**
   * Что делать, когда автоснимок по таймеру не удался (хранилище отвергло запись, сеть пропала). Правка документа от этого
   * не страдает, следующая правка попробует снова. По умолчанию ошибка пишется в консоль.
   */
  readonly onError?: (error: unknown) => void;
}

const DEFAULT_INTERVAL = 5 * 60_000;
const DEFAULT_KEEP = 50;

const newestFirst = (a: VersionInfo, b: VersionInfo) => b.createdAt - a.createdAt;

const isEmpty = (diff: SnapshotDiff) =>
  diff.added.length + diff.removed.length + diff.changed.length + diff.reordered.length === 0;

/**
 * История версий документа: снимки, сохранённые вручную (с названием) и автоматически, пока документ правят. Версию
 * можно посмотреть, сравнить с предыдущей и восстановить — одной правкой, которую можно отменить.
 *
 * ```ts
 * const history = new VersionHistory(editor, { storage: myStorage });
 * await history.save('Черновик для редактора');
 * const [latest] = await history.list();
 * await history.restore(latest.id);
 * ```
 *
 * Отдельный вход `@inkbrick/engine/versions`: приложению без истории версий она не добавляет веса.
 */
export class VersionHistory {
  private readonly storage: VersionStorage;

  private readonly now: () => number;

  private readonly onError: (error: unknown) => void;

  private readonly interval: number;

  private readonly keep: number;

  private readonly listeners = new Set<() => void>();

  private timer: ReturnType<typeof setTimeout> | undefined;

  /** Документ меняли после последнего снимка. */
  private dirty = false;

  /** Последний сохранённый снимок: автоснимок того же самого не делается. */
  private last: DocumentSnapshot | null = null;

  private readonly unsubscribe: () => void;

  constructor(
    readonly editor: Editor,
    options: VersionHistoryOptions = {},
  ) {
    this.storage = options.storage ?? memoryVersionStorage();
    this.now = options.now ?? Date.now;
    this.onError =
      options.onError ??
      ((error) => console.error('[@inkbrick/engine] Auto-saving a version failed', error));
    this.interval =
      options.autoSave === false ? 0 : (options.autoSave?.intervalMs ?? DEFAULT_INTERVAL);
    this.keep = options.autoSave === false ? 0 : (options.autoSave?.keep ?? DEFAULT_KEEP);
    // Команда восстановления живёт здесь, а не среди встроенных: разбор снимка не нужен приложению без версий.
    editor.dispatcher.register(RestoreDocumentCommand);
    this.unsubscribe = editor.store.subscribeChanges(() => this.changed());
  }

  /** Подписка на изменения списка версий (сохранили, переименовали, удалили). Возвращает отписку. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Версии, новые первыми. */
  async list(): Promise<VersionInfo[]> {
    return [...(await this.storage.list())].sort(newestFirst);
  }

  /** Снимок версии (для просмотра); `undefined` — такой нет. */
  async load(id: string): Promise<DocumentSnapshot | undefined> {
    return (await this.storage.load(id)) ?? undefined;
  }

  /** Сохраняет текущее состояние документа как версию с названием. */
  async save(label?: string): Promise<VersionInfo> {
    return this.store({ label: label?.trim() || undefined, auto: false });
  }

  /**
   * Снимает автоснимок, если документ меняли после последней версии. Обычно вызывается сам по таймеру; приложение может
   * вызвать его и раньше — например, перед закрытием страницы. Возвращает версию или `undefined`, если менять было нечего.
   */
  async autoSave(): Promise<VersionInfo | undefined> {
    this.clearTimer();

    if (!this.dirty) return undefined;

    const snapshot = this.editor.serialize();

    if (this.last && isEmpty(compareSnapshots(this.last, snapshot))) {
      this.dirty = false;

      return undefined;
    }

    const info = await this.store({ auto: true }, snapshot);

    await this.prune();

    return info;
  }

  /** Меняет название версии (пустое — убирает). */
  async rename(id: string, label: string): Promise<boolean> {
    const info = (await this.storage.list()).find((version) => version.id === id);
    const snapshot = await this.storage.load(id);

    if (!info || !snapshot) return false;

    await this.storage.save({ ...info, label: label.trim() || undefined }, snapshot);
    this.emit();

    return true;
  }

  async remove(id: string): Promise<void> {
    await this.storage.remove(id);
    this.emit();
  }

  /**
   * Что изменилось в версии по сравнению с предыдущей (более старой): добавленные, изменённые и удалённые блоки. У первой
   * версии всё её содержимое — добавленное. `undefined` — такой версии нет.
   */
  async changesIn(id: string): Promise<SnapshotDiff | undefined> {
    const versions = await this.list();
    const index = versions.findIndex((version) => version.id === id);
    const snapshot = index === -1 ? undefined : await this.storage.load(id);

    if (!snapshot) return undefined;

    const previous = versions[index + 1] ? await this.storage.load(versions[index + 1].id) : null;

    return compareSnapshots(previous ?? null, snapshot);
  }

  /**
   * Возвращает документ к версии одной правкой (`Ctrl+Z` её отменяет). Несохранённые изменения перед этим сохраняются
   * автоснимком, чтобы к ним можно было вернуться и после перезагрузки. `false` — версии нет, документ только для чтения
   * или снимок не подходит к этому документу.
   */
  async restore(id: string): Promise<boolean> {
    const snapshot = await this.storage.load(id);

    if (!snapshot || !this.editor.can('restoreDocument', { snapshot })) return false;

    if (this.dirty) await this.store({ auto: true });

    return this.editor.dispatch({ type: 'restoreDocument', payload: { snapshot } }) !== undefined;
  }

  /** Отключает автоснимки и подписку на документ. */
  dispose(): void {
    this.clearTimer();
    this.unsubscribe();
    this.listeners.clear();
  }

  private changed(): void {
    this.dirty = true;

    if (this.interval > 0 && this.timer === undefined) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        // Таймер не ждёт результата: ошибка хранилища не должна стать необработанным отказом промиса.
        this.autoSave().catch(this.onError);
      }, this.interval);
    }
  }

  private clearTimer(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);

    this.timer = undefined;
  }

  private async store(
    fields: { readonly label?: string; readonly auto: boolean },
    snapshot: DocumentSnapshot = this.editor.serialize(),
  ): Promise<VersionInfo> {
    const info: VersionInfo = {
      id: createId(),
      createdAt: this.now(),
      auto: fields.auto,
      ...(fields.label ? { label: fields.label } : {}),
    };

    await this.storage.save(info, snapshot);
    this.last = snapshot;
    this.dirty = false;
    this.clearTimer();
    this.emit();

    return info;
  }

  /** Оставляет `keep` последних автоснимков. */
  private async prune(): Promise<void> {
    const autos = (await this.list()).filter((version) => version.auto);

    for (const version of autos.slice(this.keep)) await this.storage.remove(version.id);

    if (autos.length > this.keep) this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
