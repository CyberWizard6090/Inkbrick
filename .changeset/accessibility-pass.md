---
'@inkbrick/engine': minor
'@inkbrick/react': minor
'@inkbrick/locales': minor
'@inkbrick/styles': patch
---

Accessibility pass for WCAG 2.2 AA. `DocumentView` announces to screen readers what would otherwise pass silently
(moving, deleting, duplicating and converting blocks, undo and redo, picked blocks, table edits) through a polite live
region; `announcements={false}` turns it off. `Editor.subscribeCommands` reports executed commands. Escape, then Tab
leaves the editor (Tab no longer traps the keyboard), and the editor describes it. A column divider can be moved with
two clicks instead of dragging. Small controls (to-do checkbox, toggle arrow, footnote back link, table grips, column
divider) get a 24 × 24 px hit area without changing how they look.
