---
'@inkbrick/engine': patch
'@inkbrick/react': patch
---

Faster on large documents and a smaller first bundle. The word count remembers the count of every block, so after an
edit only the changed blocks are counted again (50 000 blocks: 17 ms instead of 90 ms), and the first count of a large
document runs in slices of 8 ms instead of one long task. Copy and paste handling and the virtual list of
`renderer="virtual"` are separate chunks (the clipboard one loads right after the editor mounts): the main bundle of the
editor is 3.7 KB gzip smaller in an application built with Vite.
