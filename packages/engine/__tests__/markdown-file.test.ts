import fc from 'fast-check';
import { describe, it, expect } from 'vitest';
import { createSchemaRegistry } from '@inkbrick/document';
import { createMarkdownFile } from '@inkbrick/document/markdown';
import { Editor, ReplaceDocumentCommand, tableBlocks, tableFeature } from '../src';

function open(text: string) {
  const markdown = createMarkdownFile(text, createSchemaRegistry());
  const editor = new Editor({ markdown });
  const note = editor.document.getBlock(editor.document.rootId)!.children[0];
  const ids = editor.document.getBlock(note)!.children;
  return { editor, markdown, ids, read: () => markdown.read(editor.document) };
}

describe('Markdown file', () => {
  it.each([
    ['abc', 0, '    '],
    ['abc', 0, '\t'],
    ['abc', 0, ' '],
    ['abc', 1, '\n---\n'],
    ['abc', 1, '\n\n'],
    ['abc', 1, '\n    '],
    ['abc', 1, '\n# '],
    ['abc', 1, '&#32;'],
    ['# abc', 1, '\n'],
    ['__abc__ и _abc_', 1, '!'],
  ] as const)('reopens %s after inserting at %i: %j', (input, offset, text) => {
    const a = open(input);
    a.editor.dispatch({
      type: 'insertText',
      payload: { text, selection: { anchor: { blockId: a.ids[0], offset } } },
    });
    const saved = a.read();
    expect(saved).not.toBe(input);
    if (input.startsWith('__')) expect(saved).toBe('__a!bc__ и _abc_');
    const b = open(saved);
    expect(b.ids).toHaveLength(1);
    const original = a.editor.document.getBlock(a.ids[0])!;
    expect(b.editor.document.getBlock(b.ids[0])).toMatchObject({
      flavour: original.flavour,
      content: original.content,
    });
  });
  it('preserves arbitrary combinations of delimiters and line endings', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.constantFrom(
            '# Heading',
            '=====',
            '- - -',
            '- a',
            '  - b',
            '---',
            '* [x] test',
            '<!-- x -->',
            '> q',
            '| a |',
            '|---|',
            '~~~',
            'a',
            '\n',
            '\r',
            '\r\n',
            '\t',
            '\ufeff',
          ),
          { maxLength: 45 },
        ),
        (tokens) => {
          const text = tokens.join('');
          expect(open(text).read()).toBe(text);
        },
      ),
      { numRuns: 350, seed: 1234 },
    );
  });
  it.each([
    '',
    '   ',
    '\n\n',
    '\ufeff# Heading\r\n\r\n__bold__\r\n',
    '* a\n* b\n\n<!-- x -->',
    '---\ntitle: example\n---\n\nText',
    '> Quote\n\n~~~js\nfoo\n~~~',
    '3. item\n4. next',
    '- [x] foo\n  - nested\n- item',
    '<details>\nsecret\n</details>',
    '***\n# Hi',
    '* * *\n\n- - -',
    '* item\n    # heading\n\n    > quote',
    'Title\n=======\n\nSubtitle\n---',
    '- nested\n    > quote\n    - child',
    '6. step\n7. other\n\n- [X] Done',
  ])('preserves %j', (text) => expect(open(text).read()).toBe(text));
  it('changes one item and retains original separators through history', () => {
    const text = '\ufeff# Hello\r\n\r\n\r\n__important__\r\n\r\n* A\r\n* B\r\n\r\n<!-- end -->';
    const { editor, ids, read } = open(text);
    editor.dispatch({
      type: 'insertText',
      payload: { text: '2', selection: { anchor: { blockId: ids[3], offset: 1 } } },
    });
    expect(read()).toBe(text.replace('* B', '* B2'));
    editor.undo();
    expect(read()).toBe(text);
    editor.redo();
    expect(read()).toBe(text.replace('* B', '* B2'));
  });
  it('preserves underscore emphasis inside a changed paragraph', () => {
    const { editor, ids, read } = open('__plan__');
    editor.dispatch({
      type: 'insertText',
      payload: { text: 'i', selection: { anchor: { blockId: ids[0], offset: 3 } } },
    });
    expect(read()).toBe('__plain__');
  });
  it('restores source-only changes', () => {
    const { editor, markdown, read } = open('__a__');
    editor.dispatcher.register(ReplaceDocumentCommand);
    editor.dispatch({ type: 'replaceDocument', payload: { document: markdown.parse('**a**\n') } });
    expect(read()).toBe('**a**\n');
    editor.undo();
    expect(read()).toBe('__a__');
    editor.redo();
    expect(read()).toBe('**a**\n');
  });
  it('starts a new file without generating a title or a trailing newline', () => {
    const { editor, ids, read } = open('');
    editor.dispatch({
      type: 'insertText',
      payload: { text: 'Test', selection: { anchor: { blockId: ids[0], offset: 0 } } },
    });
    expect(read()).toBe('Test');
    editor.dispatch({
      type: 'toggleFormat',
      payload: { blockId: ids[0], from: 0, to: 4, format: 'bold' },
    });
    expect(read()).toBe('**Test**');
  });
  it('uses ordinary Markdown for a safe hard break', () => {
    const { editor, ids, read } = open('ab');
    editor.dispatch({
      type: 'insertText',
      payload: { text: '\n', selection: { anchor: { blockId: ids[0], offset: 1 } } },
    });
    expect(read()).toBe('a  \nb');
    const reopened = open(read());
    expect(reopened.editor.document.getBlock(reopened.ids[0])!.content).toEqual([
      { insert: 'a\nb' },
    ]);
  });
  it('retains the original unchanged table cells across several edits', () => {
    const text = '| A | B | C |\n| :-- | --: | --- |\n| abc   | __stay__ | xyz |';
    const markdown = createMarkdownFile(
      text,
      createSchemaRegistry(tableBlocks.map((b) => b.schema)),
    );
    const editor = new Editor({ markdown, features: [tableFeature] });
    for (const word of ['abc', 'xyz']) {
      const cell = Object.values(editor.document.dump()).find(
        (b) => b.content[0]?.insert === word,
      )!;
      editor.dispatch({
        type: 'insertText',
        payload: { text: '!', selection: { anchor: { blockId: cell.id, offset: 3 } } },
      });
    }
    expect(markdown.read(editor.document)).toBe(text.replace('abc', 'abc!').replace('xyz', 'xyz!'));
  });
  it('only updates the table cell without rewriting the alignment row', () => {
    const text = '| Key | Value |\n| :-- | --: |\n| Name | Alice |';
    const markdown = createMarkdownFile(
      text,
      createSchemaRegistry(tableBlocks.map((b) => b.schema)),
    );
    const editor = new Editor({ markdown, features: [tableFeature] });
    const cell = Object.values(editor.document.dump()).find(
      (b) => b.content[0]?.insert === 'Alice',
    )!;
    editor.dispatch({
      type: 'insertText',
      payload: { text: ' Smith', selection: { anchor: { blockId: cell.id, offset: 5 } } },
    });
    expect(markdown.read(editor.document)).toBe(text.replace('Alice', 'Alice Smith'));
  });
  it('keeps YAML and custom containers literal', () => {
    const text = '---\ntitle: Test\n---\n\n:::custom\n# example\n:::\n\n<!-- keep -->';
    const { editor, ids, read } = open(text);
    expect(ids).toHaveLength(3);
    editor.dispatch({
      type: 'insertText',
      payload: { text: '2', selection: { anchor: { blockId: ids[0], offset: 15 } } },
    });
    expect(read()).toBe(text.replace('Test', 'Test2'));
  });
  it('keeps links and images relative to the file', () => {
    const text = '[Guide](docs/index.md)\n\n![Example](../media/a.png)';
    const { editor, ids, read } = open(text);
    expect(editor.document.getBlock(ids[0])!.content[0].attributes?.link).toBe('./docs/index.md');
    expect(editor.document.getBlock(ids[1])!.props.src).toBe('../media/a.png');
    expect(read()).toBe(text);
  });
  it('recognizes automatic links, email and indented code without modifying their spelling', () => {
    const original =
      'Visit https://example.org/a_(b). <me@example.org> www.example.org\n\n    # code\n    **literal**';
    const { editor, ids, read } = open(original);
    const blocks = ids.map((id) => editor.document.getBlock(id)!);
    expect(blocks[0].content.flatMap((node) => node.attributes?.link ?? [])).toEqual([
      'https://example.org/a_(b)',
      'mailto:me@example.org',
      'https://www.example.org',
    ]);
    expect(blocks[1].flavour).toBe('block:code');
    expect(blocks[1].content).toEqual([{ insert: '# code\n**literal**' }]);
    expect(read()).toBe(original);
  });
  it('guards format, block and property commands', () => {
    const { editor, ids, read } = open('abc');
    const blockId = ids[0];
    expect(editor.can('toggleFormat', { blockId, from: 0, to: 2, format: 'underline' })).toBe(
      false,
    );
    expect(editor.can('toggleFormat', { blockId, from: 0, to: 2, format: 'bold' })).toBe(true);
    expect(editor.can('insertBlock', { flavour: 'block:formula', afterId: blockId })).toBe(false);
    expect(editor.can('setBlockProps', { blockId, props: { align: 'right' } })).toBe(false);
    expect(read()).toBe('abc');
  });
});
