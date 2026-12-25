import { validateSnapshot } from '@inkbrick/document';
import type { ProgrammaticEditor } from './ProgrammaticEditor';
import type { BatchOperation } from './operations';
import type { DocumentPatch } from '../sync';

export interface Diagnostic {
  code: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  blockId?: string;
  commandId?: string;
  operationIndex?: number;
  path?: string[];
  details?: Record<string, unknown>;
  suggestedFix?: string;
}

export class Diagnostics {
  constructor(private readonly editor: ProgrammaticEditor) {}
  validatePatch(patch: DocumentPatch) {
    return this.editor.patch.validate(patch);
  }
  validateCommand({ command, payload }: BatchOperation): Diagnostic[] {
    const check = this.editor.commands.validate(command, payload);
    if (!check.ok)
      return check.errors.map((error) => ({
        code: error.code === 'UNKNOWN_COMMAND' ? 'INVALID_COMMAND' : 'INVALID_PAYLOAD',
        severity: 'error',
        commandId: command,
        message: error.message,
        path: error.path.map(String),
      }));
    const fail = (code: string, message: string): Diagnostic[] => [
      { code, severity: 'error', commandId: command, message },
    ];
    if (this.editor.readOnly) return fail('READ_ONLY', 'Editor is read-only');
    const descriptor = this.editor.commands.describe(command);
    if (descriptor?.capabilities.requiresDOM || descriptor?.capabilities.supportsHeadless === false)
      return fail('HEADLESS_UNSUPPORTED', 'Requires a host environment');
    if (payload && typeof payload === 'object') {
      const p = payload as Record<string, unknown>;
      const block =
        typeof p.blockId === 'string' ? this.editor.document.getBlock(p.blockId) : undefined;
      if (typeof p.blockId === 'string' && !block) return fail('BLOCK_NOT_FOUND', p.blockId);
      if (typeof p.flavour === 'string' && !this.editor.schema.hasBlock(p.flavour))
        return fail('UNKNOWN_BLOCK_TYPE', p.flavour);
      if (
        command === 'setBlockProps' &&
        block &&
        this.editor.schema.hasBlock(block.flavour) &&
        !this.editor.schema.validateProps(block.flavour, { ...block.props, ...(p.props as object) })
          .success
      )
        return fail('INVALID_BLOCK_PROPS', 'Invalid property update');
      if (command === 'insertBlock' && typeof p.flavour === 'string') {
        const parentId =
          typeof p.afterId === 'string'
            ? this.editor.document.getBlock(p.afterId)?.parentId
            : p.parentId;
        const parent =
          typeof parentId === 'string' ? this.editor.document.getBlock(parentId) : undefined;
        if (!parent || !this.editor.schema.validateRelation(parent.flavour, p.flavour))
          return fail('INVALID_PARENT', 'Missing or incompatible insertion parent');
        if (!this.editor.schema.validateProps(p.flavour, p.props ?? {}).success)
          return fail('INVALID_BLOCK_PROPS', 'Invalid initial properties');
      }
      if (
        block &&
        [p.from, p.to, p.offset].some(
          (n) => typeof n === 'number' && n > this.editor.engine.inline.length(block.content),
        )
      )
        return fail('INVALID_RANGE', 'Offset exceeds block length');
    }
    return this.editor.commands.canExecute(command, payload)
      ? []
      : fail('INVALID_COMMAND', 'Command is unavailable at this position');
  }
  validateBlock(blockId: string): Diagnostic[] {
    const { document, schema } = this.editor;
    const block = document.getBlock(blockId);
    const errors: Diagnostic[] = [];
    function issue(code: string, message: string, severity: Diagnostic['severity'] = 'error') {
      errors.push({ blockId, code, message, severity });
    }
    if (!block) {
      issue('BLOCK_NOT_FOUND', 'Block is missing');
      return errors;
    }
    if (!schema.hasBlock(block.flavour)) issue('UNKNOWN_BLOCK_TYPE', block.flavour, 'warning');
    else if (!schema.validateProps(block.flavour, block.props).success)
      issue('INVALID_BLOCK_PROPS', 'Properties do not match the block schema');
    const parent = block.parentId ? document.getBlock(block.parentId) : undefined;
    if (blockId !== document.rootId && (!parent || !parent.children.includes(blockId)))
      issue('INVALID_PARENT', 'Missing or inconsistent parent');
    if (
      parent &&
      schema.hasBlock(parent.flavour) &&
      schema.hasBlock(block.flavour) &&
      !schema.validateRelation(parent.flavour, block.flavour)
    )
      issue('INVALID_PARENT', 'Disallowed nesting');
    for (const id of block.children)
      if (document.getBlock(id)?.parentId !== blockId) issue('INVALID_CHILD', id);
    return errors;
  }
  validateDocument(): Diagnostic[] {
    const snapshot = this.editor.serialize();
    const issues = Object.keys(snapshot.blocks).flatMap((id) => this.validateBlock(id));
    for (const message of validateSnapshot(snapshot, this.editor.schema))
      issues.push({ code: 'SCHEMA_MISMATCH', message, severity: 'error' });
    return issues;
  }
}
