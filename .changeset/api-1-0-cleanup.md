---
'@inkbrick/document': minor
'@inkbrick/engine': minor
'@inkbrick/react': minor
'@inkbrick/view': minor
---

**Breaking (preparing 1.0):** names that were public by accident are gone.

- `@inkbrick/document`: the unused old selection model (`EditorSelection`, `SelectionPoint`, `isCollapsed`,
  `getInlineRange`), `InlineOp` and `isEqualAttributes`. The selection lives in the engine (`editor.selection`).
- `@inkbrick/engine`: `isBlockDefinition` and `TABLE_TEXT_FORMATS`.
- `@inkbrick/react`: `EditorContext` and `EditorViewContext` (use `useEditor()` and `useEditorView()`) and
  `resolveBlockComponent`.
- `@inkbrick/view` is marked experimental. The state controllers are reached through `EditorView` and exported as types
  only; the controller classes and helpers (`normalizeTokens`, `matchInlineFormula`, `orderByGroup`, `SLASH_GROUPS`,
  `HIGHLIGHT_CURRENT`) moved to the non-public `@inkbrick/view/internal`.

`CONTRIBUTING.md` now names the stability level of every entry: stable, experimental (`view`) or internal.
