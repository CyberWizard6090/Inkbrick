import {
  DocumentView,
  MarkdownSourceView,
  useEditor,
  useEditorView,
  useMarkdownSource,
  useReadOnly,
  type DocumentRenderer,
  type MarkdownSource,
} from '@inkbrick/react';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { saveDocument, startAutosave, persistenceEnabled } from '../persistence';
import { useSandboxI18n } from '../i18n';
import { markdownPositions } from '../markdownPositions';

const viewKey = 'inkbrick-sandbox-markdown-view';
const input = () =>
  document.querySelector<HTMLTextAreaElement>('[data-inkbrick-ui="markdown-source"] textarea');

function initialSource(editor: ReturnType<typeof useEditor>, draft?: string) {
  if (draft !== undefined || !editor.markdown || !persistenceEnabled()) return draft;
  try {
    if (localStorage.getItem(viewKey) === 'source') return editor.markdown.read(editor.document);
  } catch {
    // Browser storage may be disabled.
  }
}

const SourceContext = createContext<MarkdownSource | null>(null);

export const useSource = () => useContext(SourceContext)!;

/** Режим исходного Markdown песочницы: состояние общее у переключателя в панели и у области документа. */
export function SourceModeProvider({ children, draft }: { children: ReactNode; draft?: string }) {
  const editor = useEditor();
  const [initial] = useState(() => initialSource(editor, draft));
  const source = useMarkdownSource(initial);
  useEffect(() => {
    if (!editor.markdown || !persistenceEnabled() || (draft !== undefined && source.dirty)) return;
    try {
      localStorage.setItem(viewKey, source.active ? 'source' : 'blocks');
    } catch {
      // The current view still works without local storage.
    }
  }, [editor, source.active, source.dirty, draft]);
  const pending = editor.markdown && source.dirty ? source.text : undefined;
  const latest = useRef(pending);
  useEffect(() => startAutosave(editor, () => latest.current), [editor]);
  useEffect(() => {
    const previous = latest.current;
    latest.current = pending;
    if (!editor.markdown || !persistenceEnabled() || previous === pending) return;
    if (pending === undefined) {
      void saveDocument(editor);
      return;
    }
    const save = () => void saveDocument(editor, pending);
    const timer = setTimeout(save, 400);
    window.addEventListener('pagehide', save);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', save);
    };
  }, [editor, pending]);

  return <SourceContext.Provider value={source}>{children}</SourceContext.Provider>;
}

export function SourceSwitch({ onConvert }: { onConvert: () => void }) {
  const { t } = useSandboxI18n();
  const source = useSource();
  const view = useEditorView();
  const editor = useEditor();
  const markdown = !!editor.markdown;
  const [preview, setPreview] = useState(false);
  const scroll = useRef<{ blocks?: number; source?: number }>({});
  const restore = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!source.active) return;
    const apply = restore.current;
    restore.current = null;
    apply?.();
  }, [source.active]);
  useEffect(() => {
    if (source.active || !restore.current) return;
    // StrictMode remounts the editable children and replaces their text nodes
    // after layout effects. Wait for that commit, without waiting a whole frame.
    const apply = restore.current;
    queueMicrotask(() => {
      if (restore.current !== apply) return;
      restore.current = null;
      apply();
    });
  }, [source.active]);
  const readOnly = useReadOnly();
  const convert = async () => {
    if (!window.confirm(t(markdown ? 'nav.toBlocks' : 'nav.toMarkdown'))) return;
    if (source.active && !(await source.close())) return;
    onConvert();
  };

  const showSource = async () => {
    const selection = editor.selection.get();
    scroll.current.blocks = window.scrollY;
    const ratio = window.scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight);
    restore.current = () => {
      const field = input();
      if (!field) return;
      if (selection?.type === 'text') {
        const map = markdownPositions(editor);
        const anchor = map.offset(selection.anchor, false);
        const focus = map.offset(selection.focus, false);
        const backward = anchor > focus;
        const end =
          anchor === focus
            ? anchor
            : map.offset(backward ? selection.anchor : selection.focus, true);
        field.setSelectionRange(Math.min(anchor, focus), end, backward ? 'backward' : 'forward');
      }
      window.scrollTo(
        0,
        scroll.current.source ?? ratio * (document.documentElement.scrollHeight - innerHeight),
      );
    };
    await source.open();
  };
  const showBlocks = async () => {
    const field = input();
    if (!field) return;
    const { selectionStart, selectionEnd, selectionDirection } = field;
    scroll.current.source = window.scrollY;
    const ratio = window.scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight);
    restore.current = () => {
      if (!view.getRoot()) return;
      const map = markdownPositions(editor);
      const start = map.point(selectionStart);
      const end = map.point(selectionEnd);
      window.scrollTo(
        0,
        scroll.current.blocks ?? ratio * (document.documentElement.scrollHeight - innerHeight),
      );
      if (start && end) {
        if (selectionDirection === 'backward') view.placeSelection(end, start);
        else view.placeSelection(start, end);
      }
    };
    if (!(await source.close())) restore.current = null;
  };

  return (
    <>
      <h2>{t('nav.documentMode')}</h2>
      <div role="group" aria-label={t('nav.documentMode')}>
        <button
          type="button"
          data-testid="mode-blocks"
          aria-pressed={!markdown}
          disabled={readOnly}
          onClick={() => markdown && void convert()}
        >
          {t('nav.blocks')}
        </button>
        <button
          type="button"
          data-testid="mode-markdown"
          aria-pressed={markdown}
          disabled={readOnly}
          onClick={() => !markdown && void convert()}
        >
          {t('nav.markdown')}
        </button>
      </div>
      {markdown && (
        <div data-testid="view-switch">
          {!source.active && (
            <button
              type="button"
              aria-pressed={preview}
              data-testid="preview-source"
              onClick={() => setPreview(!preview)}
            >
              {t('nav.preview')}
            </button>
          )}
          <button
            type="button"
            data-testid={source.active ? 'view-blocks' : 'view-source'}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => (source.active ? void showBlocks() : void showSource())}
          >
            {t(source.active ? 'nav.apply' : 'nav.editSource')}
          </button>
          {preview && !source.active && <SourcePreview onClose={() => setPreview(false)} />}
        </div>
      )}
    </>
  );
}

/** Документ блоками или его исходный текст — в зависимости от режима. */
export function SourceArea({ renderer }: { renderer: DocumentRenderer }) {
  const { t } = useSandboxI18n();
  const source = useSource();
  const readOnly = useReadOnly();

  if (!source.active) return <DocumentView renderer={renderer} />;

  return (
    <>
      {source.error && (
        <p className="source-error" role="alert" data-testid="source-error">
          {t(source.error === 'too-large' ? 'source.tooLarge' : 'source.rejected')}{' '}
          <button type="button" onClick={source.cancel}>
            {t('source.discard')}
          </button>
        </p>
      )}
      <MarkdownSourceView
        value={source.text}
        onChange={source.setText}
        readOnly={readOnly}
        autoFocus
      />
    </>
  );
}

function SourcePreview({ onClose }: { onClose: () => void }) {
  const editor = useEditor();
  const { t } = useSandboxI18n();
  useSyncExternalStore(
    (callback) => editor.store.subscribe(callback),
    () => editor.store.getVersion(),
  );
  return (
    <section className="source-preview" aria-label="Markdown">
      <button type="button" onClick={onClose} aria-label={t('nav.hidePanel')}>
        Markdown ×
      </button>
      <pre data-testid="markdown-preview">{editor.markdown?.read(editor.document)}</pre>
    </section>
  );
}
