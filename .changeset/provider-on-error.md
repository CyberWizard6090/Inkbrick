---
'@inkbrick/react': minor
---

New `EditorProvider` prop `onError(error, { source, flavour })`: it receives a custom block that threw while rendering and a code highlighter that threw, so an application can send them to its error tracker. Without it the errors go to the console as before.
