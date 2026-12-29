import { CommandRegistry } from '../dispatcher/CommandRegistry';
import type { OperationContext } from '@inkbrick/store';
import type { Editor } from '../editor/Editor';
import { DocumentQuery } from './query';
import type { CommandName, CommandPayload, CommandResult } from '../dispatcher/Intents';

import type { Diagnostic } from './diagnostics';
export interface OperationDiagnostic extends Diagnostic {
  step?: number;
}
export type OperationResult<T> =
  | {
      success: true;
      data: T;
      affectedBlocks: string[];
      createdBlocks: string[];
      removedBlocks: string[];
      warnings: OperationDiagnostic[];
    }
  | { success: false; errors: OperationDiagnostic[] };
export interface BatchOperation {
  command: string;
  payload?: unknown;
  ref?: string;
}
export type { OperationContext };
export type ExecutionOptions = Partial<OperationContext>;
export interface CommandPolicy {
  readonly allow?: readonly string[];
  readonly deny?: readonly string[];
  readonly maxOperations?: number;
}
export interface BatchOptions extends ExecutionOptions {
  maxOperations?: number;
}
export type BlockPosition =
  | { type: 'before' | 'after'; blockId: string }
  | { type: 'firstChild' | 'lastChild'; parentId: string }
  | { type: 'index'; parentId: string; index: number };
export interface TextRange {
  start: { blockId: string; offset: number };
  end: { blockId: string; offset: number };
}

class Rejected extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const namePattern = /^[A-Za-z_][A-Za-z0-9_]*$/;
function resolve(value: unknown, refs: Map<string, unknown>): unknown {
  if (Array.isArray(value)) return value.map((item) => resolve(item, refs));
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype)
    return value;
  if (Object.hasOwn(value, '$ref') && Object.keys(value).length === 1) {
    const path = (value as { $ref: unknown }).$ref;
    if (typeof path !== 'string') throw new Rejected('INVALID_REF', 'Expected a reference string');
    const [name, ...keys] = path.split('.');
    if (!refs.has(name)) throw new Rejected('INVALID_REF', 'Unknown reference ' + name);
    let result = refs.get(name);
    for (const key of keys) {
      if (
        !namePattern.test(key) ||
        ['constructor', 'prototype', '__proto__'].includes(key) ||
        !result ||
        typeof result !== 'object'
      )
        throw new Rejected('INVALID_REF', 'Invalid reference ' + path);
      const field = Object.getOwnPropertyDescriptor(result, key);
      if (!field || !('value' in field))
        throw new Rejected('INVALID_REF', 'Missing reference ' + path);
      result = field.value;
    }
    return structuredClone(result);
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolve(item, refs)]));
}

export class ProgrammaticCommands extends CommandRegistry {
  override register(command: import('../commands/Command').AnyCommand) {
    super.register(command);
    this.events?.emit({ type: 'capabilities:changed', revision: this.query.getRevision() });
  }
  override unregister(id: string) {
    const had = this.has(id);
    super.unregister(id);
    if (had)
      this.events?.emit({ type: 'capabilities:changed', revision: this.query.getRevision() });
  }
  private readonly unsubscribe: () => void;
  private readonly policy: CommandPolicy;

  dispose() {
    this.unsubscribe();
    this.existing.clear();
  }

  permits(command: string) {
    return (
      !this.policy.deny?.includes(command) &&
      (this.policy.allow === undefined || this.policy.allow.includes(command))
    );
  }

  withinLimit(length: number) {
    return this.policy.maxOperations === undefined || length <= this.policy.maxOperations;
  }

  private readonly existing: Set<string>;
  private reject(code: string, message: string, options: ExecutionOptions): OperationResult<never> {
    const errors: OperationDiagnostic[] = [{ code, message, severity: 'error' }];
    this.events?.emit({
      type: 'command:failed',
      errors,
      revision: this.query.getRevision(),
      context: { ...options, source: options.source ?? 'api' },
    });
    return { success: false, errors };
  }
  constructor(
    private readonly editor: Editor,
    private readonly query = new DocumentQuery(editor),
    private readonly events?: import('./events').EditorEvents,
    policy: CommandPolicy = {},
  ) {
    super(editor.dispatcher);
    this.policy = structuredClone(policy);
    if (
      policy.maxOperations !== undefined &&
      (!Number.isSafeInteger(policy.maxOperations) || policy.maxOperations < 1)
    )
      throw new RangeError('Invalid policy operation limit');
    this.existing = new Set(Object.keys(editor.document.dump()));
    this.unsubscribe = editor.store.subscribeChanges((ids) => {
      for (const id of ids) {
        if (editor.document.hasBlock(id)) this.existing.add(id);
        else this.existing.delete(id);
      }
    });
  }

  canExecute(command: string, payload: unknown): boolean {
    const caps = this.capabilitiesOf(command);
    return (
      this.permits(command) &&
      !caps?.requiresDOM &&
      caps?.supportsHeadless !== false &&
      this.editor.can(command, payload)
    );
  }

  /** Translate an explicit position into the existing insertBlock addressing convention. */
  position(position: BlockPosition) {
    const { document } = this.editor;
    const anchor = 'blockId' in position ? document.getBlock(position.blockId) : undefined;
    const parentId = 'parentId' in position ? position.parentId : anchor?.parentId;
    const parent = parentId && document.getBlock(parentId);
    if (!parent) throw new Rejected('INVALID_POSITION', 'Missing parent');
    const index =
      position.type === 'index'
        ? position.index
        : position.type === 'firstChild'
          ? 0
          : position.type === 'lastChild'
            ? parent.children.length
            : parent.children.indexOf(anchor!.id) + (position.type === 'after' ? 1 : 0);
    if (!Number.isSafeInteger(index) || index < 0 || index > parent.children.length)
      throw new Rejected('INVALID_POSITION', 'Invalid child index');
    return index ? { afterId: parent.children[index - 1] } : { parentId: parent.id };
  }

  execute<K extends CommandName>(
    command: K,
    payload: CommandPayload<K>,
    options?: ExecutionOptions,
  ): OperationResult<CommandResult<K>>;
  execute<T extends string>(
    command: T extends CommandName ? never : T,
    payload?: unknown,
    options?: ExecutionOptions,
  ): OperationResult<unknown>;
  execute(
    command: string,
    payload?: unknown,
    options: ExecutionOptions = {},
  ): OperationResult<unknown> {
    const result = this.applyOperations([{ command, payload }], false, options);
    return result.success ? { ...result, data: result.data[0] } : result;
  }

  batch(
    operations: readonly BatchOperation[],
    options: BatchOptions = {},
  ): OperationResult<unknown[]> {
    const max = options.maxOperations ?? 100;
    if (
      !Number.isSafeInteger(max) ||
      max < 1 ||
      operations.length > max ||
      !this.withinLimit(operations.length)
    )
      return this.reject('BATCH_LIMIT', 'Invalid or exceeded operation limit', options);
    return this.applyOperations(operations, true, options);
  }

  private applyOperations(
    operations: readonly BatchOperation[],
    batch: boolean,
    options: ExecutionOptions,
  ): OperationResult<unknown[]> {
    if (
      options.expectedRevision !== undefined &&
      options.expectedRevision !== this.query.getRevision()
    ) {
      return this.reject('REVISION_CONFLICT', 'The document has changed', options);
    }
    const refs = new Map<string, unknown>();
    const data: unknown[] = [];
    const affected = new Set<string>();
    const createdBlocks: string[] = [];
    const removedBlocks: string[] = [];
    const { dispatcher, document } = this.editor;
    if (dispatcher.inBatch)
      return this.reject('NESTED_BATCH', 'An editor batch is already active', options);
    let step = 0;
    let errors: OperationDiagnostic[] = [];
    try {
      dispatcher.batch(
        () => {
          for (const operation of operations) {
            const { command, ref } = operation;
            if (!this.permits(command)) throw new Rejected('COMMAND_DENIED', command);
            if (ref !== undefined && (!namePattern.test(ref) || refs.has(ref)))
              throw new Rejected('INVALID_REF', 'Invalid or duplicate reference');
            const payload = batch ? resolve(operation.payload, refs) : operation.payload;
            const validation = this.validate(command, payload);
            if (!validation.ok) {
              errors = validation.errors.map((error) => ({
                ...error,
                code: error.code === 'UNKNOWN_COMMAND' ? 'INVALID_COMMAND' : 'INVALID_PAYLOAD',
                details: { reason: error.code },
                path: error.path.map(String),
                severity: 'error',
                commandId: command,
                operationIndex: step,
                step,
              }));
              throw new Rejected('INVALID_INPUT', 'Invalid command input');
            }
            const caps = this.capabilitiesOf(command);
            if (this.editor.readOnly) throw new Rejected('READ_ONLY', 'Editor is read-only');
            if (caps?.requiresDOM || caps?.supportsHeadless === false)
              throw new Rejected('HEADLESS_UNSUPPORTED', command);
            if (batch && !caps?.supportsBatch) throw new Rejected('UNSUPPORTED_BATCH', command);
            const outcome = dispatcher.executeInBatch(command, payload);
            if (!outcome) throw new Rejected('COMMAND_REJECTED', command);
            for (const id of outcome.affected) affected.add(id);
            const { value } = outcome;
            if (ref !== undefined) refs.set(ref, value);
            data.push(value);
            step++;
          }
          for (const id of affected) {
            if (!this.existing.has(id) && document.hasBlock(id)) createdBlocks.push(id);
            if (this.existing.has(id) && !document.hasBlock(id)) removedBlocks.push(id);
          }
        },
        { context: structuredClone({ ...options, source: options.source ?? 'api' }) },
      );
      return {
        success: true,
        data,
        affectedBlocks: [...affected],
        createdBlocks,
        removedBlocks,
        warnings: [],
      };
    } catch (error) {
      if (!errors.length)
        errors.push({
          step,
          severity: 'error',
          operationIndex: step,
          commandId: operations[step]?.command,
          code: error instanceof Rejected ? error.code : 'TRANSACTION_FAILED',
          message: error instanceof Error ? error.message : String(error),
        });
      const detail = {
        revision: this.query.getRevision(),
        errors,
        context: { ...options, source: options.source ?? ('api' as const) },
      };
      this.events?.emit({ ...detail, type: 'transaction:rolledBack' });
      this.events?.emit({ ...detail, type: 'command:failed' });
      return { success: false, errors };
    }
  }
}
