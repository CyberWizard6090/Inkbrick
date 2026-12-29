import { expect, it, vi } from 'vitest';
import { ProgrammaticEditor } from '@inkbrick/engine';

vi.mock('../src/programmatic/measure', () => {
  throw new Error('Editing must not load browser measurement');
});
vi.mock('../src/programmatic/rich', () => {
  throw new Error('Editing must not load rich rendering');
});

it('edits, previews and serializes without loading print modules', () => {
  const editor = new ProgrammaticEditor();
  const [block] = editor.query.getBlocksByType('block:paragraph');
  const preview = editor.preview.execute([
    {
      command: 'replaceText',
      payload: { blockId: block.id, from: 0, to: 0, text: 'headless' },
    },
  ]);
  expect(editor.preview.apply(preview).success).toBe(true);
  expect(editor.query.getHtml()).toContain('headless');
  expect(editor.serialize().blocks[block.id].content[0].insert).toBe('headless');
});
