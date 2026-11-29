# @inkbrick/engine

The headless editor of [Inkbrick](https://github.com/CyberWizard6090/Inkbrick): `Editor`, commands, block controllers,
undo/redo and clipboard fragments. No React and no DOM, so it also runs on a server, in a worker or in tests.

```bash
npm install @inkbrick/engine @inkbrick/document
```

## Usage

```ts
import { toMarkdown } from '@inkbrick/document';
import { Editor, type CaretResult } from '@inkbrick/engine';

const editor = new Editor();
const note = editor.document.getBlock(editor.document.rootId)!.children[0];
const first = editor.document.getBlock(note)!.children[0];

editor.dispatch({
  type: 'replaceText',
  payload: { blockId: first, from: 0, to: 0, text: 'Hello' },
});

const { blockId } = editor.dispatch({
  type: 'insertBlock',
  payload: { flavour: 'block:heading', afterId: first, props: { level: 2 } },
}) as CaretResult;

editor.dispatch({ type: 'replaceText', payload: { blockId, from: 0, to: 0, text: 'Section' } });
editor.undo();

toMarkdown(editor.document, { schema: editor.schema });
const snapshot = editor.serialize(); // plain JSON, load it back with deserializeDocument
```

- **Commands:** `editor.dispatch(intent)`, `editor.execute(type, payload)` and `editor.can(type, payload)`. The commands
  are described in `CommandMap`: the name gives the payload type and the result type (`undefined` when the command did
  not run). Add your own commands to `CommandMap` with `declare module '@inkbrick/engine'` to have them checked too;
  an undeclared command still works, untyped. Every command runs in a
  transaction: it applies completely or not at all.
- **History:** `undo`, `redo`, `canUndo`, `canRedo`; typing is grouped into one step.
- **Read-only:** `editor.setReadOnly(true)` rejects every change.
- **Features:** the base editor knows only text blocks. Tables, columns, the table of contents, toggles and footnotes
  are features you plug in: `new Editor({ features: [tableFeature, columnsFeature] })`. A feature
  (`defineFeature`) brings its blocks, commands, checks before commands, work after commands and a `setup(editor)`
  hook. A block definition can name the feature it needs (`feature`), so `new Editor({ blocks: columnsBlocks })` works
  too.
- **Custom blocks:** `new Editor({ blocks })` adds schemas and controllers of your own blocks.

## Public API

`@inkbrick/engine` exports the stable API: `Editor` and its options, intents and their results, your own blocks and
commands (`defineBlockController`, `defineBlockCommand`), clipboard fragments, the optional block sets (`tableBlocks`,
`tocBlocks`, `columnsBlocks`, `toggleBlocks`, `footnoteBlocks`) and reading and editing tables from code. It follows
semantic versioning.

`@inkbrick/engine/html` turns HTML (a paste, an import) into a fragment: `htmlToFragment(html)` in a browser, or
`htmlToFragment(html, { parser })` on a server, where `parser` is any object with `parseFromString` (for example
`new (new JSDOM('').window.DOMParser)()` from jsdom, or linkedom's `DOMParser`). It is a separate entry so that an editor can load it lazily.

`@inkbrick/engine/versions` keeps a version history of the document: named versions and automatic snapshots in a storage
you provide (`VersionHistory`), comparison by blocks (`compareSnapshots`) and restoring a version as one undoable edit.

`@inkbrick/engine/internal` holds the mechanisms behind it — single command objects, table and column helpers, merged
cell ranges. `@inkbrick/react` uses them; they are **not** a public contract and may change in any release. If an
application needs one of them, open an issue: that is a reason to widen the public entry.

The React UI lives in [`@inkbrick/react`](https://www.npmjs.com/package/@inkbrick/react).

## License

MIT
