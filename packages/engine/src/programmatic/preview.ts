import { cloneDocument, SchemaRegistry } from '@inkbrick/document';
import { tableFeature } from '../table/tableBlocks';
import { columnsFeature } from '../columns';
import { Editor } from '../editor/Editor';
import type { EditorFeature } from '../feature';
import { applyPatch, type DocumentPatch } from '../sync';
import {
  ProgrammaticCommands,
  type BatchOperation,
  type ExecutionOptions,
  type OperationResult,
} from './operations';
import type { ProgrammaticEditor } from './ProgrammaticEditor';
import type { ChangeDescriptor } from './diff';
import type { Diagnostic } from './diagnostics';

export interface PreviewResult {
  valid: boolean;
  baseRevision: string;
  changes: ChangeDescriptor[];
  affectedBlocks: string[];
  createdBlocks: string[];
  removedBlocks: string[];
  diagnostics: Diagnostic[];
}
type Plan = { operations: readonly BatchOperation[] } | { patch: DocumentPatch };

export class Preview {
  private readonly plans = new WeakMap<
    PreviewResult,
    {
      plan: Plan;
      revision: string;
      implementations: unknown[];
      createdBlocks: string[];
      removedBlocks: string[];
    }
  >();
  constructor(
    private readonly editor: ProgrammaticEditor,
    private readonly features: readonly EditorFeature[],
  ) {}
  execute(operations: readonly BatchOperation[]) {
    return this.simulate({ operations });
  }
  private simulate(input: Plan): PreviewResult {
    const editor = this.editor;
    const baseRevision = editor.revision.get();
    const result: PreviewResult = {
      baseRevision,
      valid: false,
      changes: [],
      affectedBlocks: [],
      createdBlocks: [],
      removedBlocks: [],
      diagnostics: [],
    };
    try {
      const implementations: unknown[] = [];
      if ('operations' in input) {
        if (!editor.commands.withinLimit(input.operations.length)) {
          result.diagnostics.push({
            severity: 'error',
            code: 'BATCH_LIMIT',
            message: 'Policy operation limit exceeded',
          });
          return result;
        }
        for (const { command } of input.operations) {
          if (!editor.commands.permits(command)) {
            result.diagnostics.push({
              severity: 'error',
              code: 'COMMAND_DENIED',
              message: command,
              commandId: command,
            });
            return result;
          }
          if (!editor.commands.describe(command)?.capabilities.supportsPreview) {
            result.diagnostics.push({
              severity: 'error',
              code: 'PREVIEW_UNSUPPORTED',
              message: 'Command does not support preview',
              commandId: command,
            });
            return result;
          }
          implementations.push(editor.commands.get(command));
        }
      }
      const plan = structuredClone(input);
      const fork = this.fork();
      let ids: string[];
      if ('patch' in plan) ids = Object.keys(applyPatch(fork, structuredClone(plan.patch)).blocks);
      else {
        const response = new ProgrammaticCommands(fork).batch(structuredClone(plan.operations));
        if (!response.success) {
          result.diagnostics = response.errors.map((error) => ({
            code: error.code,
            message: error.message,
            severity: 'error',
            operationIndex: error.step,
            path: error.path?.map(String),
          }));
          return result;
        }
        ids = response.affectedBlocks;
      }
      result.changes = editor.diff.compareAffected(
        ids,
        (id) => editor.document.getBlock(id),
        (id) => fork.document.getBlock(id),
      );
      result.affectedBlocks = [...new Set(result.changes.map((change) => change.blockId))];
      for (const item of result.changes) {
        if (item.type === 'BlockCreated') result.createdBlocks.push(item.blockId);
        if (item.type === 'BlockDeleted') result.removedBlocks.push(item.blockId);
      }
      result.valid = true;
      this.plans.set(result, {
        plan,
        revision: baseRevision,
        implementations,
        createdBlocks: [...result.createdBlocks],
        removedBlocks: [...result.removedBlocks],
      });
    } catch (error) {
      result.diagnostics.push({
        severity: 'error',
        code: 'patch' in input ? 'INVALID_PATCH' : 'PREVIEW_UNSUPPORTED',
        message: String(error),
      });
    }
    return result;
  }
  private fork() {
    const editor = this.editor;
    for (const feature of this.features) {
      if (feature === tableFeature || feature === columnsFeature || feature.previewSafe) continue;
      if (
        feature.guards?.length ||
        feature.normalizers?.length ||
        feature.afterCommand?.length ||
        feature.setup
      ) {
        throw new Error('Feature has not opted into isolated preview: ' + feature.name);
      }
    }
    const schema = new SchemaRegistry(editor.schema.getAllBlockSchemas());
    for (const inline of editor.schema.getAllInlineSchemas()) schema.registerInline(inline);
    const document = cloneDocument(editor.document);
    // Never run plugin setup or controller lifecycle hooks in a speculative editor.
    const fork = new Editor({
      schema,
      document,
      features: this.features.map(({ name, normalizers, guards, afterCommand }) => ({
        name,
        normalizers,
        guards,
        afterCommand,
      })),
    });
    for (const command of editor.dispatcher.commands.values()) fork.dispatcher.register(command);
    if (editor.markdown) fork.dispatcher.addGuard(editor.markdown.guard);
    fork.engine.pinned = editor.engine.pinned && { ...editor.engine.pinned };
    fork.setReadOnly(editor.readOnly);
    return fork;
  }
  apply(preview: PreviewResult, options: ExecutionOptions = {}): OperationResult<unknown[]> {
    const stored = this.plans.get(preview);
    if (!stored)
      return {
        success: false,
        errors: [
          { severity: 'error', code: 'INVALID_PREVIEW', message: 'Unknown or invalid preview' },
        ],
      };
    const { revision, plan, implementations } = stored;
    if (
      !this.editor.revision.matches(revision) ||
      (options.expectedRevision !== undefined && options.expectedRevision !== revision)
    )
      return {
        success: false,
        errors: [{ severity: 'error', code: 'REVISION_CONFLICT', message: 'Preview is stale' }],
      };
    if ('operations' in plan) {
      if (
        plan.operations.some(
          ({ command }, index) => this.editor.commands.get(command) !== implementations[index],
        )
      )
        return {
          success: false,
          errors: [
            {
              severity: 'error',
              code: 'PREVIEW_UNSUPPORTED',
              message: 'Command registration changed',
            },
          ],
        };
      return this.editor.commands.batch(plan.operations, {
        ...options,
        expectedRevision: revision,
      });
    }
    try {
      const applied = applyPatch(
        this.editor,
        plan.patch,
        structuredClone({ ...options, source: options.source ?? 'remote' }),
      );
      return {
        success: true,
        data: [applied],
        affectedBlocks: Object.keys(applied.blocks),
        createdBlocks: [...stored.createdBlocks],
        removedBlocks: [...stored.removedBlocks],
        warnings: [],
      };
    } catch (error) {
      return {
        success: false,
        errors: [{ severity: 'error', code: 'INVALID_PATCH', message: String(error) }],
      };
    }
  }
  readonly patch = {
    preview: (patch: DocumentPatch) => this.simulate({ patch }),
    validate: (patch: DocumentPatch) => this.simulate({ patch }).diagnostics,
    apply: (patch: DocumentPatch, options: ExecutionOptions = {}) => {
      const result = this.simulate({ patch });
      return result.valid
        ? this.apply(result, options)
        : { success: false as const, errors: result.diagnostics };
    },
  };
}
