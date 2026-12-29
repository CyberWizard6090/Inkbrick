# Programmatic editing

`ProgrammaticEditor` works in Node and in a browser. Use the same schema and features when loading a saved document. Keep application authorization outside the editor.

## Inspect and approve a change

```ts
import { ProgrammaticEditor, tableFeature, toggleFeature } from '@inkbrick/engine';

const editor = new ProgrammaticEditor({ features: [tableFeature, toggleFeature] });
const [paragraph] = editor.query.getBlocksByType('block:paragraph');
const preview = editor.preview.execute([
  { command: 'replaceText', payload: { blockId: paragraph.id, from: 0, to: 0, text: 'Draft' } },
]);
if (preview.valid) {
  const result = editor.preview.apply(preview, {
    source: 'automation',
    actorId: 'draft-worker',
    correlationId: 'draft-42',
    expectedRevision: preview.baseRevision,
  });
  if (!result.success) console.error(result.errors);
}
```

Preview runs on an isolated copy. Apply accepts the original result object from that editor and
replays the stored operations after checking revision and command identity. Treat generated block
IDs in a preview as provisional. Use references between operations and read final IDs from the
applied result. An invalid or expired plan must be recreated. The default batch limit also applies to previews.

Plugin commands must explicitly support preview and batching. Set `previewSafe` on features with
hooks only if their guards, normalizers and after-command hooks are pure with respect to the host.
Preview omits setup and controller lifecycle callbacks. Use declarative guards for checks that
must also run on the isolated model. The real dispatcher always checks its active guards on apply.

## Context and events

Pass `source`, `operationId`, `correlationId`, `actorId`, `metadata` and `expectedRevision` as
options on execute or batch. Use structured-cloneable metadata. Context is available through
`transaction.context`, command events, change subscriptions, local patches and history replay.
Revisions track local store changes. Clearing history alone does not advance them.

```ts
const off = editor.events.on('document:changed', ({ blockIds, revision, context }) => {
  console.log(revision, context?.operationId, blockIds);
});
editor.semantic.section.create({ title: 'Findings', level: 1 });
off();
```

A committed change emits transaction, block, document and revision events before command
notifications. A failed programmatic transaction emits rollback and failure events. Subscribing
to `feature:registered` replays installed features. Register commands through `editor.commands`
for capability notifications. Programmatic events are local to the editor instance.

## Semantic operations

- Use `semantic.section.create({ title, level, parentId, afterId })`, `move(id, targetId, position)`,
  `remove(id)`, `replace(id, fragment)` or `extract(id)`. The section includes its heading.
- Use `semantic.document.append(block)`, `prepend(block)`, `insertMarkdown(markdown, parentId, afterId)`,
  `insertFragment(fragment, parentId, afterId)` and `normalizeHeadings()`.
- Use `semantic.block.duplicate(id)`, `wrap(id, flavour)`, `group(ids, flavour)`, `unwrap(id)`
  and `ungroup(id)`. The default wrapper needs `toggleFeature`. Grouping expects consecutive siblings.
- Use `semantic.content.extract(range)`, `replaceRange(range, text)` and `replaceAll(search, replacement)`.
  Ranges contain start and end points with blockId and UTF-16 offset.

## Diff, transport and diagnostics

Compare snapshots with `editor.diff.compare(before, after)` or individual blocks with
`compareBlocks(a, b)`. Transport uses the existing `DocumentPatch` format with complete blocks
and null deletion markers. Use `patch.validate(patch)` for diagnostics, `patch.preview(patch)`
to inspect the effect, and `patch.apply(patch, options)` for trusted remote updates. Remote
updates follow synchronization semantics and can change a read-only editor. They can invalidate
overlapping local history. Use commands for undoable local edits.

`diagnostics.validateDocument()`, `validateBlock(id)`, `validateCommand({ command, payload })`
and `validatePatch(patch)` return arrays. Unknown preserved block types produce warnings.

## Page layout and output

```ts
editor.layout.configure({
  width: 794,
  height: 1123,
  margins: { top: 72, bottom: 72 },
  columns: 2,
  gap: 24,
  header: 'Findings',
  footer: '{page}',
  breakBefore: [],
  anchors: [],
});
// In Node, pass an isolated Playwright Page. In a browser omit the argument.
const { pages } = await editor.layout.measure(page);
const svg = await editor.render.render({ format: 'svg', pageId: pages[0].id });
const issues = editor.layout.validate();
```

Dimensions are CSS pixels. Page numbers start at one and columns at zero. Anchors specify
blockId, page, x, y, width, height and optional wrap. Geometry is an array because a block
can span several regions. Settings belong to the editor instance. Persist them separately from
document snapshots. Supply a synchronous text measurement function as the second argument to
configure for host font metrics. The default estimates character widths.

Browser measurement waits for fonts and images and uses DOM ranges for line geometry.
Read `lineBoxes` in page coordinates. Table rows and cells include a containerId.
The measured layout is reused by getPages and render until edits or configuration changes.
Measure again after external assets change. For repeatable results configure fontFamily
and supply fonts as an array of objects with family, data (a base64 WOFF2 data URL),
optional weight and italic. Install or embed every face used by the document.

HTML and SVG preserve styled text, images, merged cells, repeated table headings and
Temml formulas. SVG viewers need foreignObject and MathML support. Use embedded images
for portable output. In Node without browser measurement, layout uses approximate metrics,
HTML flows continuously and SVG is limited to one viewport. In this mode only layout JSON
supports page selection. Single-page HTML and SVG require browser measurement to prevent
including content from adjacent pages. Pass a page to
`editor.render.render({ format: 'svg' }, page)` for measured pagination.
Use `render.register(format, renderer)` for a
host renderer. Its render method receives a detached document snapshot and options.
The returned function unregisters the renderer.

For PNG or PDF, pass an isolated Chromium page owned by the caller to
`await editor.render.print(page, { format: 'pdf' })`. This replaces the page content and viewport.
PNG captures the complete vertical page stack. Supply pageId for a single page.
The engine imports no browser automation or PDF libraries.

## Local performance checks

Run `node --expose-gc scripts/programmatic-bench.mjs` from the repository root.
An optional second checkout path selects a baseline. Each run uses 100, 1,000, 10,000 and
100,000 paragraphs. Times are milliseconds. Memory is sampled heap usage after each case,
not peak process memory. Baseline reads return live model references. Programmatic reads clone
results. Compare multiple runs under similar machine load before choosing regression thresholds.

## Feature setup and persistence

Declare dependencies by manifest ID (or feature name for features without a manifest).
Install the dependencies explicitly. The editor orders setup, skips missing optional
dependencies and rejects missing required dependencies, cycles and duplicate manifest IDs.
Version ranges remain descriptive. The host resolves package versions.

Block schemas can supply either the existing `migrate(props, fromVersion)` callback or a
`migrations` map keyed by source version. For version 3 use keys 1 and 2 for steps
1 → 2 and 2 → 3. Missing steps abort loading. The registry clones props before calling
migration code. Keep callbacks deterministic and free of external side effects.

## Feature properties

A feature can declare direct block properties with `properties`. Each descriptor has a
unique id, flavour, key, label and defaultValue. Numeric controls require min and max,
select controls require labelled options and toggle controls accept booleans. Register
the corresponding prop on the block schema. Use `editor.properties.list(blockIds)`
to read mixed selections and `editor.properties.set(blockIds, id, value)` for a single
undoable update. Passing undefined requests a reset. Invalid or stale selections roll back.

Call `editor.dispose()` when permanently discarding an editor. Feature teardown runs in
reverse order, including for a partially initialized feature whose setup throws. The
hook must tolerate partial setup. Speculative preview editors never run lifecycle hooks.

## Host integrations

`new ProgrammaticEditor({ commandPolicy: { allow, deny, maxOperations } })` limits the
programmatic commands, semantic helpers and operation previews. Deny takes precedence.
Per-call batch options cannot raise the host limit. This is not authorization. Keep
the editor, raw dispatcher, trusted patch API and storage credentials in the host.
Only expose selected operations and enforce document access on the server.

Use `editor.integrations.registerCodec(id, { encode, decode })` for text formats.
Encoding receives a detached snapshot. Decoding validates and migrates a separate
document and never replaces the live editor. Registration returns a cleanup function.

Register a reader per block flavour with `registerReferences(flavour, read)`. Readers
return local or external block references and resource IDs from detached blocks.
`references()` flags unresolved local IDs. The host resolves external documents.
Use `resources.use(provider)` and `preload()` to cache the referenced resource URLs.
Use `resources.release(id)` to cancel or refresh. The host controls access, URL
validation, expiry and storage. This does not rewrite existing image source fields.

`editor.integrations.connect(transport)` subscribes to trusted ordered patches and
returns a disconnect function. Incoming updates bypass local history and are not
echoed. The host owns authentication, delivery, retries and conflict resolution.
Dispose the editor to disconnect and cancel pending resource requests.
