import { buildSync } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

const require = createRequire(import.meta.url);
const root = resolve(process.argv[2] ?? '.');
const output = resolve(mkdtempSync('node_modules/.programmatic-'), 'bench.cjs');
const entry = (name) => resolve(root, 'packages', name, 'src/index.ts');
buildSync({
  stdin: {
    contents: "export * from '@inkbrick/engine'; export {createDocument} from '@inkbrick/document'",
    resolveDir: root,
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: output,
  alias: {
    '@inkbrick/document/markdown': resolve(root, 'packages/document/src/markdown.ts'),
    '@inkbrick/document': entry('document'),
    '@inkbrick/engine': entry('engine'),
    '@inkbrick/store': entry('store'),
    zod: require.resolve('zod', { paths: [resolve('packages/document')] }),
  },
});
const { Editor, ProgrammaticEditor, createDocument, findMatches } = require(output);
const Constructor = ProgrammaticEditor ?? Editor;
function measure(size) {
  const document = createDocument();
  const [note] = document.getChildren(document.rootId);
  const [first] = document.getChildren(note.id);
  const ids = [first.id];
  for (let i = 1; i < size; i++) {
    const id = 'b' + i;
    document._setBlock({ ...first, id, content: [{ insert: 'Sample paragraph ' + i }] });
    ids.push(id);
  }
  document._setBlock({ ...note, children: ids });
  const editor = new Constructor({ document });
  const stats = { size };
  function time(key, fn) {
    const start = performance.now();
    fn();
    stats[key] = Number((performance.now() - start).toFixed(3));
  }
  const ops = ids.slice(0, 10).map((blockId) => ({
    command: 'replaceText',
    payload: { blockId, from: 0, to: 0, text: 'a' },
  }));
  time('read1000', () => {
    for (let i = 0; i < 1000; i++)
      if (editor.query) editor.query.getBlock(ids[i % size]);
      else document.getBlock(ids[i % size]);
  });
  time('search', () => findMatches(editor, 'paragraph ' + (size - 1)));
  time('batch10', () => {
    if (editor.commands) {
      if (!editor.commands.batch(ops).success) throw Error('Batch rejected');
    } else editor.batch(() => ops.forEach((op) => editor.execute(op.command, op.payload)));
  });
  if (editor.describe) {
    time('manifest', () => editor.describe());
    time('preview', () => {
      const result = editor.preview.execute(ops);
      if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
    });
  }
  time('serialize', () => editor.serialize());
  stats.heapMiB = Math.round(process.memoryUsage().heapUsed / 1048576);
  console.log(JSON.stringify(stats));
}
for (const size of [100, 1000, 10000, 100000]) {
  globalThis.gc?.();
  measure(size);
}
