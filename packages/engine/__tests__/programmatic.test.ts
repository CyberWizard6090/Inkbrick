import { describe, expect, it } from 'vitest';
import { ProgrammaticEditor, columnsBlocks, tableFeature, footnoteFeature } from '@inkbrick/engine';

describe('feature discovery without a DOM', () => {
  it('reflects installed features, implicit column support and live command availability', () => {
    const plain = new ProgrammaticEditor();
    expect(plain.capabilities.has('table.sort')).toBe(false);
    expect(plain.features.list()).toEqual([]);
    const editor = new ProgrammaticEditor({
      features: [tableFeature, footnoteFeature, tableFeature],
      blocks: columnsBlocks,
    });
    expect(editor.features.list().map((item) => item.id)).toEqual(['table', 'footnote', 'columns']);
    expect(editor.schema.describe('block:table')?.title).toBeTruthy();
    expect(editor.capabilities.has('table.sort')).toBe(true);
    expect(editor.capabilities.has('columns.resize')).toBe(true);
    expect(editor.capabilities.has('footnote.create')).toBe(true);
    editor.commands.unregister('sortTableRows');
    expect(editor.capabilities.has('table.sort')).toBe(false);
    expect(
      editor.features.describe('table')?.capabilities.some((item) => item.id === 'table.sort'),
    ).toBe(false);
  });
  it('supports independent plugin manifests and defensive copies', () => {
    const editor = new ProgrammaticEditor({
      features: [
        {
          name: 'plugin',
          manifest: {
            id: 'plugin',
            title: 'Plugin',
            version: '2.0.0',
            capabilities: [
              {
                id: 'plugin.read',
                version: 1,
                title: 'Read',
                category: 'custom',
                description: 'Read the selection',
                commands: [],
                requiresDOM: false,
                supportsHeadless: true,
              },
            ],
          },
        },
      ],
    });
    const item = editor.capabilities.describe('plugin.read')!;
    item.title = 'changed';
    expect(editor.capabilities.describe(item.id)?.title).toBe('Read');
    expect(editor.features.has('plugin')).toBe(true);
  });
});
