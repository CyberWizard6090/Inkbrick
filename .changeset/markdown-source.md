---
'@inkbrick/document': minor
'@inkbrick/engine': minor
'@inkbrick/react': minor
'@inkbrick/locales': minor
'@inkbrick/styles': minor
---

Markdown source mode: `useMarkdownSource()` and `MarkdownSourceView` in `@inkbrick/react` show the document as Markdown
text with syntax highlighting and bring the edits back as one undoable edit. `mergeMarkdown` (`@inkbrick/document/markdown`)
re-parses only the changed parts: untouched blocks keep their ids, colors and everything Markdown cannot express (table of
contents, columns, custom blocks). New engine command `replaceDocument` (`ReplaceDocumentCommand`) replaces the document,
changing only the blocks that differ.

For .md files, pass a `createMarkdownFile(text, schema)` session from `@inkbrick/document/markdown` to
`new Editor({ markdown })`. The visual editor filters unsupported formatting and block actions. Call
`markdown.read(editor.document)` to save the current text. The file session preserves unchanged source
fragments, including line endings and list markers, and tracks source replacements through undo and redo.
