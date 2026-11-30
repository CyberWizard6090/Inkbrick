---
'@inkbrick/react': patch
'@inkbrick/view': patch
---

Server-side rendering: the text of every block is now in the server HTML (before, the blocks came out empty until the
browser drew them), and hydration matches the server markup. `@inkbrick/view` exports `renderInlineToString` and
`renderCodeToString`, string versions of `renderInline` and `renderCode`. `renderer="virtual"` draws the start of the
document on the server and in the first frame of hydration instead of nothing; the word count is exact in the server
markup. Components use an isomorphic layout effect, so React 18 no longer warns about `useLayoutEffect` on the server.
See `docs/ssr.md`.
