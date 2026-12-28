import { PropertyNumber } from './PropertyControls';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useEditor, useReadOnly } from '@inkbrick/react';
import { useSandboxI18n } from '../i18n';

export function useToolTarget() {
  const editor = useEditor();

  const [target, setTarget] = useState<string>();
  useEffect(() => {
    function select(event: Event) {
      if (!(event.target instanceof Element)) return;
      const el = event.target.closest<HTMLElement>('.playground-content [data-block-id]');
      if (!el || el.matches('[data-inkbrick-block="page"],[data-inkbrick-block="note"]')) return;
      setTarget(el.dataset.blockId);
    }
    document.addEventListener('pointerdown', select, true);
    document.addEventListener('focusin', select, true);
    return () => {
      document.removeEventListener('pointerdown', select, true);
      document.removeEventListener('focusin', select, true);
    };
  }, []);
  useSyncExternalStore(
    (cb) => editor.store.subscribe(cb),
    () => editor.store.getVersion(),
  );
  const current = useSyncExternalStore(
    (cb) => editor.selection.subscribe(cb),
    () => editor.selection.get(),
    () => null,
  );
  useEffect(() => {
    if (current?.type === 'text') setTarget(current.focus.blockId);
    if (current?.type === 'cells') setTarget(current.tableId);
    if (current?.type === 'blocks') setTarget(current.ids[0]);
  }, [current]);
  const block = target ? editor.store.getBlock(target) : undefined;
  const ancestor = (flavour: string) => {
    let parent = block;
    while (parent && parent.flavour !== flavour)
      parent = parent.parentId ? editor.store.getBlock(parent.parentId) : undefined;
    return parent;
  };
  const ids =
    current?.type === 'blocks'
      ? current.ids
      : current?.type === 'text' && current.anchor.blockId !== current.focus.blockId
        ? editor.blocksBetween(current.anchor, current.focus)
        : [];
  const selected = ids.flatMap((id) => editor.store.getBlock(id) ?? []);
  const columns = ancestor('block:columns');
  const table = ancestor('block:table');
  return {
    block,
    selected,
    columns,
    table,
    image: ancestor('block:image'),
    spacing: table ?? columns ?? block,
  };
}
export type ToolTarget = ReturnType<typeof useToolTarget>;
export function Spacing({ block }: { block: ToolTarget['block'] }) {
  const editor = useEditor();
  const readOnly = useReadOnly();
  const { t } = useSandboxI18n();
  if (readOnly || editor.markdown) return null;
  if (block?.flavour !== 'block:columns') return null;
  const key = 'columnGap';
  const value = Number(block.props[key] ?? 10);
  return (
    <PropertyNumber
      id="columnGap-value"
      sliderId={key}
      label={t('nav.gap')}
      max={80}
      defaultValue={10}
      value={value}
      onChange={(n) =>
        editor.dispatch({
          type: 'setBlockProps',
          payload: { blockId: block.id, props: { columnGap: n } },
        })
      }
    />
  );
}
