import type { BaseBlock } from '@inkbrick/document';
import type { ProgrammaticEditor } from './ProgrammaticEditor';
import type { OperationContext, OperationDiagnostic } from './operations';
import type { CommandEvent } from '../dispatcher/Dispatcher';
import { report } from '../report';

export type EditorEventName =
  | 'command:executed'
  | 'command:failed'
  | 'transaction:committed'
  | 'transaction:rolledBack'
  | 'document:changed'
  | 'block:created'
  | 'block:updated'
  | 'block:deleted'
  | 'block:moved'
  | 'revision:changed'
  | 'feature:registered'
  | 'capabilities:changed';
export interface EditorEvent {
  type: EditorEventName;
  revision: string;
  context?: OperationContext;
  command?: CommandEvent;
  errors?: OperationDiagnostic[];
  blockId?: string;
  blockIds?: readonly string[];
  featureId?: string;
  source?: 'edit' | 'undo' | 'redo';
}
type Listener = (event: EditorEvent) => void;

export class EditorEvents {
  private readonly detachStore: () => void;
  private readonly detachCommands: () => void;
  dispose() {
    this.detachStore();
    this.detachCommands();
    this.listeners.clear();
  }
  private listeners = new Map<EditorEventName, Set<Listener>>();
  constructor(private readonly editor: ProgrammaticEditor) {
    const known = new Map<string, BaseBlock>(Object.entries(editor.document.dump()));
    this.detachStore = editor.store.subscribeChanges((ids, info) => {
      editor.query.clearPagination();
      const detail = { ...info, blockIds: ids, revision: editor.revision.get() };
      const changes: EditorEvent[] = [];
      const moved = new Set<string>();
      for (const id of ids) {
        const before = known.get(id),
          after = editor.document.getBlock(id);
        if (before && after) {
          if (before.parentId !== after.parentId) moved.add(id);
          if (before.children !== after.children) {
            const prev = before.children.filter(
              (child) => editor.document.getBlock(child)?.parentId === id,
            );
            const next = after.children.filter((child) => known.get(child)?.parentId === id);
            next.forEach((child, i) => {
              if (prev[i] !== child) moved.add(child);
            });
          }
        }
        changes.push({
          ...detail,
          type: !before ? 'block:created' : !after ? 'block:deleted' : 'block:updated',
          blockId: id,
        });
      }
      for (const id of ids) {
        const block = editor.document.getBlock(id);
        if (block) known.set(id, block);
        else known.delete(id);
      }
      this.emit({ ...detail, type: 'transaction:committed' });
      for (const change of changes) this.emit(change);
      for (const blockId of moved) this.emit({ ...detail, type: 'block:moved', blockId });
      this.emit({ ...detail, type: 'document:changed' });
      this.emit({ ...detail, type: 'revision:changed' });
    });
    this.detachCommands = editor.subscribeCommands((command) =>
      this.emit({
        type: 'command:executed',
        revision: editor.revision.get(),
        command,
        context: command.context,
      }),
    );
  }
  on(type: EditorEventName, listener: Listener) {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    this.listeners.set(type, set);
    set.add(listener);
    if (type === 'feature:registered')
      for (const feature of this.editor.features.list())
        listener({ type, revision: this.editor.revision.get(), featureId: feature.id });
    return () => {
      set.delete(listener);
    };
  }
  emit(event: EditorEvent) {
    for (const listener of [...(this.listeners.get(event.type) ?? [])])
      try {
        listener(event);
      } catch (error) {
        report(error);
      }
  }
}
