---
'@inkbrick/engine': minor
'@inkbrick/react': minor
'@inkbrick/styles': minor
'@inkbrick/locales': minor
---

Version history of a document. `@inkbrick/engine/versions` (a separate entry) saves named versions and automatic snapshots
while the document is edited, into a storage the application provides (`VersionHistory`, `memoryVersionStorage`), compares
snapshots by blocks (`compareSnapshots`: added, removed, changed, reordered) and restores a version as one undoable edit
(command `restoreDocument`). `VersionHistoryPanel` in `@inkbrick/react` lists versions, previews one read-only with the
added and changed blocks marked, renames, deletes and restores. Styles are the `versions` part of `@inkbrick/styles`; the
strings are `versions.*` in `@inkbrick/locales`.
