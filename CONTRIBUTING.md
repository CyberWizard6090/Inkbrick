# Contributing to Inkbrick

Thanks for helping! This guide covers the setup, the checks every change must pass and the conventions of the
code base.

## Setup

Requirements: Node.js ≥ 22.18 and pnpm 12 (the exact version is `packageManager` in `package.json`; with Corepack it is picked
up automatically).

```bash
pnpm install
pnpm test:e2e:install   # browsers for Playwright, once
pnpm dev                # sandbox at http://127.0.0.1:5173
```

## Checks

CI runs all of them; please run the relevant ones locally before opening a pull request.

| Command               | What it checks                                                                                                         |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`      | TypeScript 7 (strict) across all packages, tests and the sandbox                                                       |
| `pnpm lint`           | ESLint; Prettier and ESLint also run on staged files in the pre-commit hook                                            |
| `pnpm test:coverage`  | Unit tests (Vitest) with coverage thresholds — the build fails if coverage drops                                       |
| `pnpm check:i18n`     | Dictionaries (en, ru, the German example): keys, `{placeholders}`, untranslated strings                                |
| `pnpm test:e2e`       | End-to-end tests (Playwright) in Chromium, Firefox and WebKit                                                          |
| `pnpm test:visual`    | Screenshots of the document, menus and themes against baselines (Chromium)                                             |
| `pnpm size`           | Bundle size budget (minified + gzip), measured with esbuild and with Vite (Rolldown)                                   |
| `pnpm audit`          | Known vulnerabilities in dependencies — must be zero; runs daily in CI (not on every PR)                               |
| `pnpm bench`          | Load measurements (not a gate; run when you touch the model, store or rendering)                                       |
| `pnpm test:load`      | Load tests of the engine with time budgets: 50 000 blocks, a 100 × 20 table, mass edits                                |
| `pnpm test:load:e2e`  | Load tests in Chromium on the built sandbox: typing, paste, deletion, tables, images                                   |
| `pnpm test:csp`       | The built sandbox under the strict CSP from `SECURITY.md`: any violation fails (`pnpm build` first)                    |
| `pnpm check:packages` | The packed packages: publint, types (attw), clean install, Node import, Vite and webpack (`pnpm build:packages` first) |

**Two TypeScripts.** `pnpm typecheck` runs TypeScript 7 (the native compiler, installed as `tsgo`). The tools that need the
compiler's JavaScript API — typescript-eslint, typedoc, the `.d.ts` build in tsup and the public API test — use
`typescript` 6.0, the last version that has one. Both read the same `tsconfig.json`, so code that passes one passes the
other.

**Visual tests.** `tests/visual` compares screenshots with baselines in `tests/visual/__screenshots__`. Fonts and
antialiasing differ between systems, so the baselines are made by CI only: after an intended change of the look, run the
_Visual baselines_ workflow on the branch (Actions → Visual baselines → Run workflow); it commits the new screenshots.
A screenshot without a baseline is skipped, so locally the suite mostly skips. A failed comparison uploads a report
with the expected, actual and diff images.

**Two size measurements.** esbuild splits chunks by whole files, so code that only a lazy chunk uses can land in the
chunk the main bundle loads (it happens with the Markdown export of the source mode); Vite (Rolldown) splits after
tree shaking, as applications are built. The Vite numbers are what an application really loads first; both have budgets.

**Stability checks.** Besides the unit tests:

- _Property-based tests_ (`properties.test.ts`, `clipboard-properties.test.ts`, fast-check) build hundreds of random
  documents, texts and HTML, and shrink a failure to a minimal counterexample. `FC_RUNS=2000 pnpm vitest run` runs more
  cases; a counterexample found this way goes into the regressions block as an ordinary test.
- _Golden snapshots_ (`packages/document/__tests__/fixtures`): documents saved by earlier formats must open and export
  exactly as before. Never edit a `*.snapshot.json`; when the format changes (`SNAPSHOT_VERSION`), keep the old fixtures, add a `v<N>-*` one for the new version (the test requires it) and write a migration. The expectations
  (`.md`, `.html`, `.txt`, `.resaved.json`) are regenerated with `UPDATE_GOLDEN=1` — read the git diff.
- _Strict console_: a test that prints through `console.error` or `console.warn` fails (see above); an expected message is
  declared with `expectConsole(/pattern/)` (it must appear) or `allowConsole(/pattern/)` (it may appear).
- _Leaks and failures_: `leaks.test.tsx` mounts and unmounts the editor and checks window/document listeners and garbage
  collection; `error-injection.test.tsx` and `versions-errors.test.ts` check that a throwing block, a refusing version
  store and a failing lazy chunk do not break the editor.
- _Mutation testing_ (`pnpm test:mutation`, Stryker, about 20 minutes, weekly in CI): small changes are made to the
  Markdown merge, the inline parser and the URL checks, and a test must fail for each. A _survived_ mutation is a place
  the tests do not check; `url-boundaries.test.ts` was written from such a report. The job fails below 65 %.
- _Flaky tests_: CI writes a JSON report for every E2E shard and prints the tests that passed only on a retry into the job
  summary (`scripts/flaky-report.mjs`).

Load tests fail when a scenario exceeds its time budget; `LOAD_BUDGET_SCALE=2` widens every budget on a slow machine
(CI uses 2). Each run prints a table of the measured times.

## Architecture

```
packages/document  model, schemas, serialization, export   — no React, no DOM
packages/store     transactions, history, subscriptions       — no React
packages/locales   UI dictionaries: English and on-demand languages — no React, no dependencies
packages/engine    Editor, commands, controllers               — no React
packages/dom       UI parts in plain DOM (color-picker, image-tools, code-highlight, keys) — no React, no editor
packages/view      EditorView, selection, beforeinput, inline rendering, UI controllers — no React
packages/react     EditorProvider, DocumentView, UI            — React components over view, loads parts of dom lazily
packages/styles    CSS: tokens, layers, data-attribute contract
```

### Layers and new packages

Each package imports only the packages below it. The order is `LAYERS` in `eslint.config.js`:

- `document` → `store` → `engine` → `view` → `react`;
- `locales` and `dom` depend on nothing; `view` and `react` use them;
- `view` holds everything of the UI that needs the DOM but not a framework; `react` adds the components;
- `spellcheck` depends on nothing in Inkbrick; the application plugs it into `react` (which knows only its interface);
- only `react` imports React.

ESLint rejects an import against the order, by name or by a path into another package's folder.
`scripts/__tests__/boundaries.test.ts` checks that every package with code is listed in `LAYERS` and that the order has
no cycles.

**Public API.** What a package's entry exports is its public contract. `scripts/__tests__/public-api.test.ts` keeps the
list of exported names of every entry in a snapshot: a name that became public by accident (through `export *`) or
disappeared fails the test. When the change is intended, update the snapshot (`pnpm vitest run scripts -u`) and note it
in a changeset (`pnpm changeset`). Prefer explicit named exports to `export *` in an entry. The exception is a module that is
also loaded lazily (`import('./blocks/CodeBlock')`): a named re-export makes bundlers put it into the main chunk, `export *`
does not. `pnpm size` catches this. Mechanisms other packages need but
applications should not rely on go to a separate `internal` entry (`@inkbrick/engine/internal`,
`@inkbrick/view/internal`; used by other packages and tests only, the sandbox may not import them).

**Stability for 1.0.** Each entry has one of three levels:

- **stable** — `@inkbrick/document` (and `/markdown`), `store`, `engine` (and `/html`, `/versions`), `locales`, `dom`
  (and its entries), `react`, `spellcheck`, and the `data-inkbrick-*` / CSS token contract of `styles`. Semantic
  versioning: a removed or changed name is a major version.
- **experimental** — `@inkbrick/view`. Its API was shaped by one binding (React) and may change in minor versions until a
  second binding uses it.
- **internal** — every `internal` entry. No guarantees; applications must not import it.

A new **package** is worth it only when at least one of these is true:

1. it is useful without the editor;
2. it brings other peer dependencies (a framework, a heavy library);
3. it needs its own release cycle or is a replaceable adapter.

Otherwise it is a folder in an existing package, with its own entry in `exports` when it must stay out of the main bundle
(`@inkbrick/document/markdown`, `@inkbrick/dom/color-picker`). Parts of the interface without a framework go to
`@inkbrick/dom` as a new entry, not as a new package.

For a new package:

- give it `tsconfig.json`, `tsup.config.ts` and `vitest.config.ts` like `packages/dom`;
- add a line in `LAYERS`;
- add a path in `tsconfig.json`;
- add a case in `scripts/size.mjs`;
- keep the shared version: all packages are released together under one version.

### Where things live

The packages are the **library**; `apps/sandbox` is the **demonstration** that uses it. The boundary is checked by
`scripts/__tests__/boundaries.test.ts` and by ESLint (`no-restricted-imports`).

| Belongs in the library (`packages/*`)                                               | Belongs in the sandbox (`apps/sandbox`)                                              |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Blocks, commands, schemas, controllers, UI components and their styles              | Pages and navigation: the editor and the table editor, the switch between them       |
| Strings the editor shows (`packages/locales`, en and ru)                            | Strings of the sandbox itself (`apps/sandbox/src/i18n`: menus, debug panel, notices) |
| Everything with a documented public API (`docs/`) and a bundle budget (`pnpm size`) | Demo data and generators (sample, random and 50,000-block documents)                 |
| Opt-in blocks and panels (`tableBlocks`, `TocPanel`, `FindReplacePanel`, …)         | The debug panel, tools menus, import and export of files, autosave                   |
| `data-inkbrick-*` attributes, the contract for application styles                   | `window.__inkbrick` and the test ids that E2E tests use to drive the demo            |
| —                                                                                   | An example of a custom block (`blocks/counter.tsx`) and an example language (`de`)   |

Rules that follow from it:

- The library never imports from `apps/` and never mentions the sandbox (no `window.__inkbrick`, no sandbox strings).
- The sandbox imports packages only through their public entry (`@inkbrick/react`), never through `src/` paths.
- A string belongs to exactly one dictionary: a key is either an editor key or a sandbox key, never both
  (`pnpm check:i18n` fails otherwise). If a sandbox needs an editor string, it uses `useT()` from the package.
- If something in the sandbox turns out to be useful to every user of the library, it moves to a package together with
  its tests, docs and ru/en strings.

Dependencies only point down this list. Data flow:
`beforeinput / keydown → Editor.dispatch(intent) → command → Transaction → Change → Document → subscribers → React`.

## Conventions

- **Every document change goes through a command** (`editor.dispatch`). Never mutate blocks: they are immutable.
- **Untrusted input is validated** at the boundary (snapshots, clipboard, URLs) — see [SECURITY.md](SECURITY.md).
- **Algorithms over the tree must be linear.** `packages/engine/__tests__/scaling.test.ts` fails on quadratic growth.
- **Styling** uses the stable `data-inkbrick-*` attributes and `:where()` inside `@layer` (see `docs/styling.md`);
  `packages/styles/__tests__/contract.test.ts` enforces it.
- **UI strings** live in the dictionaries (`packages/locales` for the editor, `apps/sandbox/src/i18n` for the sandbox);
  every key needs `en` and `ru`, and `pnpm check:i18n` checks that the keys, the `{placeholders}` and the translations match.
- **Comments explain why**, not what. Code comments and docs are written in Russian; public API docs in English
  are welcome too.
- **The console is strict in unit tests.** A `console.error` or `console.warn` during a test fails it (React warnings
  about `act`, hydration or keys, a block without a component, errors of the library). A test that waits for a message
  declares it: `expectConsole(/text/)` from `tests/support/strictConsole.ts`; it fails if the message is not printed.
  Wrap updates a test causes by hand (`editor.dispatch`, `editor.undo()`) in `act`, and wait for async ones with `waitFor`
  of Testing Library, not `vi.waitFor`.
- **Tests:** a bug fix comes with a test that fails without the fix. UI behaviour that does not need a real browser
  is tested in jsdom (`packages/react/tests/harness.tsx`); real-browser behaviour in `tests/E2E`.

## Branching

Work is accumulated in `develop` and released to `master` in one go:

- `master` is always releasable and `develop` is the integration branch; nothing is pushed to either directly, both are
  changed by pull requests only.
- Every task lives in a short-lived branch cut from `develop`, named `type/short-description` with the same types as
  commit messages: `feat/touch-drag`, `fix/caret-after-split`, `docs/styling-guide`.
- Open a pull request **into `develop`** early, keep it up to date with `develop`, and merge it with **squash**, so that
  `develop` gets one commit per task (the squash commit message follows the commit format below).
- Delete the branch after merging.
- A release is one pull request `develop` → `master`, merged with a **merge commit** (not squash), so that `master`
  keeps the commit of every task. In it, `pnpm version-packages` turns the collected changesets into the new version and
  the packages' `CHANGELOG.md` (see _Versions and releases_). The release is tagged `vX.Y.Z` on `master` (the tag starts
  `release.yml`), then `develop` is brought up to date with `master`.
- Urgent fixes of a released version are cut from `master`, merged into `master`, and then merged back into `develop`.
- A `release/x.y` branch is created only when an older major version has to be maintained next to the current one;
  fixes are cherry-picked into it.

## Commit messages

Every commit message follows [Conventional Commits](https://www.conventionalcommits.org/) and is written in English:

`type(scope): description`

Allowed types:

- `feat` — new functionality
- `fix` — bug fixes
- `refactor` — internal restructuring without behavior changes
- `test` — test changes
- `chore` — maintenance tasks
- `ci` — CI/CD configuration
- `docs` — documentation
- `build` — build system and dependencies

The scope is required and names the affected area, for example `document`, `store`, `engine`, `react`, `styles`,
`sandbox`, `e2e`, `deps`, `ci` or `docs`. Breaking changes are marked with `!` and explained in a
`BREAKING CHANGE:` footer.

Examples:

- `feat(react): add touch drag for block handles`
- `fix(engine): keep the caret after undoing a split`
- `refactor(store): isolate listener error reporting`
- `test(document): cover repairSnapshot for cyclic trees`
- `docs(security): describe the CSP requirements`

The `commit-msg` hook (`.husky/commit-msg`) rejects messages that do not match.

## Commit granularity

- One logical change per commit; the message says what changed and why.
- Keep unrelated changes in separate commits, and independent refactoring apart from behavior changes.
- Include the tests with the implementation.
- No vague messages such as `fix`, `update`, `final` or `changes`.
- Each commit should be understandable when reviewed on its own.

## Versions and releases

Versions and changelogs are managed with [Changesets](https://github.com/changesets/changesets) (`.changeset/`):

- **Every user-visible change** of a package comes with a changeset: run `pnpm changeset`, pick the packages and the kind
  of change (`patch` — a fix, `minor` — a new feature, `major` — a breaking change) and write one or two sentences for the
  changelog. The file goes into the same pull request. CI (`Changeset` job) fails a pull request that changes a package
  without one; docs, tests and the sandbox need none.
- **All `@inkbrick/*` packages share one version** (`fixed` in `.changeset/config.json`): they are released together and
  depend on each other.
- **Pre-release.** The packages are in `alpha` pre-release mode (`.changeset/pre.json`): versions come out as
  `0.1.0-alpha.N`. Before 1.0, `pnpm changeset pre exit` leaves it.
- **Release.** In the release pull request `develop` → `master`, run `pnpm version-packages`: it raises the versions and
  writes `CHANGELOG.md` in every package from the collected changesets (and deletes them). After merging, tag `vX.Y.Z` on
  `master`; the tag publishes the packages (`release.yml`, `NPM_TOKEN` secret), alpha versions under the `alpha` dist-tag.
- The root `CHANGELOG.md` keeps the history up to the introduction of changesets.

## Pull requests

- Keep a pull request focused on one task or a closely related set of changes; its title follows the same format.
- Add a changeset for user-visible changes of the packages: `pnpm changeset` (CI checks it, see _Versions and releases_).
- A pull request needs green CI.
