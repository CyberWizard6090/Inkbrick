import { describe, expect, it } from 'vitest';
import { ProgrammaticEditor, type EditorFeature } from '@inkbrick/engine';

const feature: EditorFeature = {
  name: 'spacing',
  properties: [
    {
      id: 'spacing.before',
      key: 'spaceBefore',
      label: 'Before',
      flavour: 'block:paragraph',
      control: 'number',
      min: 0,
      max: 80,
      defaultValue: 10,
    },
  ],
};

describe('headless property controls', () => {
  it('updates mixed selections with one undo and respects read-only', () => {
    const editor = new ProgrammaticEditor({ features: [feature] });
    editor.semantic.document.append({ flavour: 'block:paragraph', props: { spaceBefore: 20 } });
    const ids = editor.query.getBlocksByType('block:paragraph').map((block) => block.id);
    expect(editor.properties.list(ids)[0].mixed).toBe(true);
    expect(editor.properties.set(ids, 'spacing.before', 81)).toBe(false);
    expect(editor.properties.set(ids, 'spacing.before', 12)).toBe(true);
    expect(editor.properties.list(ids)[0]).toMatchObject({ mixed: false, value: 12 });
    editor.undo();
    expect(editor.properties.list(ids)[0].mixed).toBe(true);
    editor.setReadOnly(true);
    expect(editor.properties.set(ids, 'spacing.before', 15)).toBe(false);
  });

  it('rolls back earlier writes if the selection is stale', () => {
    const editor = new ProgrammaticEditor({ features: [feature] });
    const ids = editor.query.getBlocksByType('block:paragraph').map((block) => block.id);
    const before = editor.serialize();
    expect(editor.properties.set([...ids, 'missing'], 'spacing.before', 12)).toBe(false);
    expect(editor.serialize()).toEqual(before);
  });

  it('cleans up in reverse order exactly once, including on setup failure', () => {
    const log: string[] = [];
    const a = {
      name: 'a',
      teardown() {
        log.push('a');
      },
    };
    const b = {
      name: 'b',
      teardown() {
        log.push('b');
      },
    };
    const editor = new ProgrammaticEditor({ features: [a, b] });
    editor.dispose();
    editor.dispose();
    expect(log).toEqual(['b', 'a']);
    expect(
      () =>
        new ProgrammaticEditor({
          features: [
            a,
            {
              ...b,
              setup() {
                throw new Error('failed');
              },
            },
          ],
        }),
    ).toThrow('failed');
    expect(log).toEqual(['b', 'a', 'b', 'a']);
  });
});
