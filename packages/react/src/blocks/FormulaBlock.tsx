import { backgroundAttrs } from './backgroundAttrs';
import { isColorName, isHexColor } from '@inkbrick/document';
import { useCallback, useEffect, useRef, useState } from 'react';

import { MAX_FORMULA_LENGTH } from '@inkbrick/document';

import { useIsomorphicLayoutEffect } from '../hooks/useIsomorphicLayoutEffect';
import { useEditorView } from '../hooks/useEditorView';
import { pickBlock } from '../pick/actions';
import { useT } from '../hooks/useT';
import { LazyFormulaPalette } from '../formula/LazyFormulaPalette';
import { useSnippetInsert } from '../formula/snippet';
import { FormulaView } from '../math/FormulaView';
import type { BlockViewProps } from '../ui/types';

/** Keep the committed formula in the document while a modal edits a local draft. */
export function FormulaBlock({ block, editor, selected, readOnly }: BlockViewProps) {
  const t = useT();
  const view = useEditorView();
  const { color } = block.props;
  const attrs = backgroundAttrs(block);
  const ink = isColorName(color)
    ? 'var(--inkbrick-color-' + color + ')'
    : isHexColor(color)
      ? color
      : undefined;
  const latex = typeof block.props.latex === 'string' ? block.props.latex : '';
  const [editing, setEditing] = useState(latex === '' && !readOnly);
  const [draft, setDraft] = useState(latex);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const labelFormula = useCallback(() => {
    // A MathML subtree does not reliably supply an accessible button name.
    // Sync it with the renderer's DOM update without scheduling a second render.
    if (readOnly) return;
    const display = host.current?.querySelector('.formula-display');
    const text = display?.querySelector('[data-inkbrick-part="formula-render"]')?.textContent;
    display?.setAttribute('aria-label', text?.trim() || latex);
  }, [latex, readOnly]);
  const restoreFocus = useRef(false);
  const modal = useRef<HTMLDialogElement>(null);
  const insertSnippet = useSnippetInsert(field, draft, setDraft);
  useIsomorphicLayoutEffect(() => {
    const dialog = modal.current;
    if (!editing || !dialog) {
      if (restoreFocus.current && !readOnly)
        host.current
          ?.querySelector<HTMLElement>('.formula-display,.formula-empty')
          ?.focus({ preventScroll: true });
      restoreFocus.current = false;
      return;
    }
    restoreFocus.current = true;
    if (dialog.showModal) dialog.showModal();
    else dialog.open = true;
    field.current?.focus({ preventScroll: true });
    return () => {
      dialog.close?.();
    };
  }, [editing, readOnly]);

  const selectFormula = () => {
    if (!readOnly) pickBlock(editor, view, block.id);
  };

  const open = () => {
    setDraft(latex);
    setError(null);
    setEditing(true);
  };
  useEffect(() => {
    if (readOnly) setEditing(false);
  }, [readOnly]);

  const settle = useCallback((state: 'ready' | 'error', message?: string) => {
    setError(state === 'error' ? (message ?? '') : null);
  }, []);

  const commit = () => {
    if (draft !== latex) {
      editor.dispatch({
        type: 'setBlockProps',
        payload: { blockId: block.id, props: { latex: draft } },
      });
    }

    setEditing(false);
  };

  const cancel = () => {
    setDraft(latex);
    setEditing(false);
  };

  return (
    <div
      ref={host}
      className="block block-formula"
      data-inkbrick-block="formula"
      {...attrs}
      style={{ ...attrs.style, color: ink }}
      data-block-id={block.id}
      data-selected={selected || undefined}
      contentEditable={false}
    >
      {!editing && !readOnly && latex && (
        <div
          role="group"
          className="formula-actions"
          data-inkbrick-ui="formula-actions"
          aria-label={t('formula.edit')}
        >
          <button type="button" onClick={open}>
            {t('formula.edit')}
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(latex);
              } catch {
                open();
                requestAnimationFrame(() => field.current?.select());
              }
            }}
          >
            {t('contextMenu.copy')} LaTeX
          </button>
        </div>
      )}
      {editing && !readOnly && (
        <dialog
          ref={modal}
          className="inkbrick-formula-dialog"
          data-inkbrick-ui="formula-dialog"
          aria-label={t('formula.edit')}
          onCancel={(e) => {
            e.preventDefault();
            cancel();
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Escape') {
              e.preventDefault();
              cancel();
            }
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              commit();
            }
          }}
        >
          <header>
            <strong>{t('formula.edit')}</strong>
            <button type="button" onClick={cancel}>
              {t('formula.cancel')}
            </button>
            <button type="button" data-primary="" onClick={commit}>
              {t('formula.apply')}
            </button>
          </header>
          <div className="formula-editor" data-inkbrick-part="formula-editor">
            <textarea
              ref={field}
              className="formula-source"
              data-inkbrick-part="formula-source"
              aria-label={t('formula.source')}
              aria-invalid={error !== null || undefined}
              placeholder={t('formula.placeholder')}
              spellCheck={false}
              rows={5}
              maxLength={MAX_FORMULA_LENGTH}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <div className="formula-preview" data-inkbrick-part="formula-preview">
              <FormulaView latex={draft} display showError onSettled={settle} />
            </div>
            <LazyFormulaPalette onInsert={insertSnippet} />
            <div className="formula-hint" data-inkbrick-part="formula-hint">
              {t('formula.hint')}
            </div>
          </div>
        </dialog>
      )}
      {latex === '' ? (
        <button
          type="button"
          className="formula-empty"
          data-inkbrick-part="formula-empty"
          disabled={readOnly}
          onClick={open}
        >
          {t('formula.empty')}
        </button>
      ) : (
        <div
          className="formula-display"
          data-inkbrick-part="formula-display"
          role={readOnly ? undefined : 'button'}
          aria-label={readOnly ? undefined : latex}
          tabIndex={readOnly ? undefined : 0}
          onClick={selectFormula}
          onKeyDown={(event) => {
            if (!readOnly && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault();
              event.stopPropagation();
              selectFormula();
            }
          }}
        >
          <FormulaView latex={latex} display showError onSettled={labelFormula} />
        </div>
      )}
    </div>
  );
}
