---
'@inkbrick/engine': minor
---

Version history of a document in a separate entry, `@inkbrick/engine/versions`: named versions and automatic snapshots
while the document is edited, into a storage the application provides (`VersionHistory`, `memoryVersionStorage`),
comparison of snapshots by blocks (`compareSnapshots`: added, removed, changed, reordered) and restoring a version as one
undoable edit (command `restoreDocument`). There is no ready-made panel in `@inkbrick/react` yet; the sandbox has an
example (Tools → Version history).
