import { expect, it, vi } from 'vitest';
import { ProgrammaticEditor, type DocumentPatch } from '@inkbrick/engine';

it('validates decoded documents without replacing live state', () => {
  const editor = new ProgrammaticEditor();
  const api = editor.integrations;
  const remove = api.registerCodec('custom', { encode: JSON.stringify, decode: JSON.parse });
  const input = api.encode('custom');
  expect(api.decode('custom', input)).not.toBe(editor.document);
  expect(() => api.decode('custom', '{}')).toThrow();
  expect(api.encode('custom')).toBe(input);
  remove();
  expect(() => api.encode('custom')).toThrow();
});

it('collects broken local references and deduplicates resources', async () => {
  const editor = new ProgrammaticEditor();
  const api = editor.integrations;
  const resolve = vi.fn(async () => 'https://example.org/a.png');
  api.resources.use({ resolve });
  api.registerReferences('block:paragraph', () => [
    { kind: 'resource', resourceId: 'image' },
    { kind: 'block', relation: 'caption', blockId: 'missing' },
  ]);
  expect(api.references().some((item) => item.broken)).toBe(true);
  await Promise.all([api.preload(), api.preload()]);
  expect(resolve).toHaveBeenCalledTimes(1);
  api.resources.release('image');
  await api.preload();
  expect(resolve).toHaveBeenCalledTimes(2);
  editor.dispose();
  await expect(api.resources.resolve('image')).rejects.toThrow();
});

it('forwards local edits once, reports invalid patches and detaches on disposal', () => {
  const editor = new ProgrammaticEditor();
  const send = vi.fn();
  const onError = vi.fn();
  const unsubscribe = vi.fn();
  let receive!: (patch: DocumentPatch) => void;
  editor.integrations.connect({
    send,
    onError,
    subscribe(fn) {
      receive = fn;
      return unsubscribe;
    },
  });
  const [block] = editor.query.getBlocksByType('block:paragraph');
  receive({ blocks: { [block.id]: { ...block, content: [{ insert: 'remote' }] } } });
  expect(editor.query.getText()).toContain('remote');
  expect(send).not.toHaveBeenCalled();
  receive({ blocks: { [editor.document.rootId]: null } });
  expect(onError).toHaveBeenCalledOnce();
  editor.semantic.document.append({ flavour: 'block:paragraph' });
  expect(send).toHaveBeenCalledOnce();
  editor.dispose();
  editor.dispose();
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it('applies host command limits to preview, direct calls and semantic batches', () => {
  const deny = ['insertBlock'];
  const editor = new ProgrammaticEditor({ commandPolicy: { deny, maxOperations: 1 } });
  deny.length = 0;
  const op = { command: 'insertBlock', payload: { flavour: 'block:paragraph' } };
  expect(editor.commands.canExecute(op.command, op.payload)).toBe(false);
  expect(editor.preview.execute([op]).diagnostics[0].code).toBe('COMMAND_DENIED');
  expect(editor.semantic.document.append(op.payload)).toMatchObject({
    success: false,
    errors: [{ code: 'COMMAND_DENIED' }],
  });
  expect(editor.commands.batch([op, op], { maxOperations: 100 })).toMatchObject({
    success: false,
    errors: [{ code: 'BATCH_LIMIT' }],
  });
  expect(editor.preview.execute([op, op]).diagnostics[0].code).toBe('BATCH_LIMIT');
});
