---
'@inkbrick/document': patch
'@inkbrick/engine': patch
'@inkbrick/react': patch
'@inkbrick/locales': patch
---

Fixes found by the new property-based and error-injection tests.

- Markdown: a code span inside link text (``[`a`](url)``) is read as a link; a line with only a tab and `>` no longer makes the parser loop until the block limit; code that starts with a backtick keeps its delimiters when it has outer spaces.
- A custom block that throws while rendering shows a placeholder instead of taking the whole editor down; the block is drawn again once it changes (`block.failed` message).
- `VersionHistory`: a failed autosave no longer ends as an unhandled promise rejection; it goes to the new `onError` option (the console by default).
- A lazy chunk that fails to load (network, a stale address after a deploy) no longer ends as an unhandled rejection and is tried again next time.
