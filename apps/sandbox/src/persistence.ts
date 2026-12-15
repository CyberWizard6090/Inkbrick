import type { Editor } from '@inkbrick/engine';
import { memoryVersionStorage, type VersionStorage } from '@inkbrick/engine/versions';

import type { SandboxMessage } from './i18n';
import { createSandboxEditor, createSandboxSchema, parseSnapshot } from './sandboxEditor';

const DB_NAME = 'inkbrick-sandbox';
const STORE = 'documents';
/** Версии документа (история версий): по записи `{ info, snapshot }` на версию. */
const VERSIONS = 'versions';
const DOCUMENT_KEY = 'document';
const KEY_PREFIX = 'inkbrick-sandbox-';

/** Сохраняем после паузы в правках; у большого документа пауза длиннее: сериализация 50 000 блоков заметна. */
const SAVE_DELAY_MS = 400;
const LARGE_SAVE_DELAY_MS = 2000;
const LARGE_DOCUMENT = 5000;

let disabled = false;

/**
 * Сохранение включено по умолчанию. Автоматические тесты (`navigator.webdriver`) стартуют с чистого документа,
 * поэтому для них оно выключено; `?persist=1` и `?persist=0` задают режим явно.
 */
export function persistenceEnabled(): boolean {
  const param = new URLSearchParams(window.location.search).get('persist');

  if (param === '1') return true;
  if (param === '0') return false;

  return !navigator.webdriver;
}

// Документ лежит в IndexedDB, а не в localStorage: тот вмещает около 5 МБ, а 50 000 блоков — десятки мегабайт.
let connection: Promise<IDBDatabase | null> | undefined;

function open(): Promise<IDBDatabase | null> {
  connection ??= new Promise((resolve) => {
    try {
      // Версия 2 добавила хранилище версий документа.
      const request = indexedDB.open(DB_NAME, 2);

      request.onupgradeneeded = () => {
        const db = request.result;

        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        if (!db.objectStoreNames.contains(VERSIONS)) db.createObjectStore(VERSIONS);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      // IndexedDB недоступна (приватный режим): документ просто не запоминается
      resolve(null);
    }
  });

  return connection;
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
  name: string = STORE,
): Promise<T | undefined> {
  const db = await open();

  if (!db) return undefined;

  return new Promise((resolve) => {
    try {
      const transaction = db.transaction(name, mode);
      const request = action(transaction.objectStore(name));

      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => resolve(undefined);
      transaction.onabort = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

export const writeStoredDocument = (value: unknown) =>
  run('readwrite', (store) => store.put(value, DOCUMENT_KEY));

const removeStoredDocument = () => run('readwrite', (store) => store.delete(DOCUMENT_KEY));

export async function openMarkdown(text: string) {
  const { createMarkdownFile } = await import('@inkbrick/document/markdown');
  const schema = createSandboxSchema();
  return createSandboxEditor(schema, undefined, createMarkdownFile(text, schema));
}

export async function saveDocument(editor: Editor, draft?: string): Promise<void> {
  if (disabled || !persistenceEnabled()) return;

  await writeStoredDocument(
    editor.markdown
      ? { format: 'markdown', text: editor.markdown.read(editor.document), draft }
      : editor.serialize(),
  );
}

export interface RestoredEditor {
  draft?: string;
  editor: Editor;
  notice?: SandboxMessage;
}

export async function restoreEditor(): Promise<RestoredEditor> {
  const stored = persistenceEnabled()
    ? await run('readonly', (store) => store.get(DOCUMENT_KEY))
    : undefined;

  if (stored === undefined) return { editor: createSandboxEditor() };

  if (
    stored &&
    typeof stored === 'object' &&
    'format' in stored &&
    stored.format === 'markdown' &&
    'text' in stored &&
    typeof stored.text === 'string'
  ) {
    const draft = 'draft' in stored && typeof stored.draft === 'string' ? stored.draft : undefined;
    try {
      return { editor: await openMarkdown(stored.text), draft };
    } catch (error) {
      // A file can grow beyond the parser limits during visual editing. Leave
      // IndexedDB untouched and let the user download or shorten the source.
      if (!(error instanceof RangeError)) throw error;
      return {
        editor: await openMarkdown(''),
        draft: draft ?? stored.text,
        notice: { key: 'notice.markdownRecovery' },
      };
    }
  }
  const schema = createSandboxSchema();

  try {
    const { document, fixes } = parseSnapshot(stored, schema);

    return {
      editor: createSandboxEditor(schema, document),
      notice:
        fixes.length > 0
          ? { key: 'notice.restoredFixed', params: { count: fixes.length } }
          : undefined,
    };
  } catch {
    await removeStoredDocument();

    return { editor: createSandboxEditor(), notice: { key: 'notice.restoreFailed' } };
  }
}

export function startAutosave(editor: Editor, draft?: () => string | undefined): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let large = false;

  const flush = () => {
    if (timer === undefined) return;

    clearTimeout(timer);
    timer = undefined;
    large = Object.keys(editor.document.dump()).length > LARGE_DOCUMENT;
    void saveDocument(editor, draft?.());
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') flush();
  };
  const unsubscribe = editor.store.subscribe(() => {
    clearTimeout(timer);
    timer = setTimeout(flush, large ? LARGE_SAVE_DELAY_MS : SAVE_DELAY_MS);
  });

  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', onVisibility);

  return () => {
    unsubscribe();
    clearTimeout(timer);
    window.removeEventListener('pagehide', flush);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

type StoredVersion = {
  readonly info: Parameters<VersionStorage['save']>[0];
  readonly snapshot: Parameters<VersionStorage['save']>[1];
};

/**
 * Хранилище истории версий песочницы — в той же базе IndexedDB, что и документ. Если сохранение выключено (тесты,
 * `?persist=0`), версии живут в памяти до перезагрузки.
 */
export function createVersionStorage(): VersionStorage {
  if (!persistenceEnabled()) return memoryVersionStorage();

  return {
    list: async () =>
      (
        (await run('readonly', (store) => store.getAll(), VERSIONS)) as StoredVersion[] | undefined
      )?.map((record) => record.info) ?? [],
    load: async (id) =>
      ((await run('readonly', (store) => store.get(id), VERSIONS)) as StoredVersion | undefined)
        ?.snapshot,
    save: async (info, snapshot) => {
      await run('readwrite', (store) => store.put({ info, snapshot }, info.id), VERSIONS);
    },
    remove: async (id) => {
      await run('readwrite', (store) => store.delete(id), VERSIONS);
    },
  };
}

export async function clearSandboxStorage(): Promise<void> {
  disabled = true;

  const db = await open();

  db?.close();
  connection = undefined;

  await new Promise<void>((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(DB_NAME);

      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
      request.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });

  try {
    const keys: string[] = [];

    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);

      if (key?.startsWith(KEY_PREFIX)) keys.push(key);
    }

    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    // localStorage недоступен: удалять нечего
  }
}

export function downloadDocument(editor: Editor, draft?: string): void {
  const md = editor.markdown;
  const data = md
    ? (draft ?? md.read(editor.document))
    : JSON.stringify(editor.serialize(), null, 2);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  const link = document.createElement('a');

  link.href = URL.createObjectURL(
    new Blob([data], { type: md ? 'text/markdown;charset=utf-8' : 'application/json' }),
  );
  link.download = 'inkbrick-document-' + stamp + (md ? '.md' : '.json');
  document.body.append(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
