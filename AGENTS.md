# Project Overview

`91-web-nostalgic` is an official web frontend for [91](https://github.com/nianzhibai/91).

- **Stack**: Vite / React 19 / TypeScript / react-router / plain CSS / npm; backend SDK `@91/client` (vendored in `vendor/`)
- **Structure**:
  - `src/pages` — Public pages (home, listing, video detail, shorts, upload, share)
  - `src/components` — Shared UI components
  - `src/shorts` — Shorts feed playback, gestures, fullscreen
  - `src/admin` — Admin panel (`drive/`, `settings/`, `telegram/`, …)
  - `src/lib` — Shared helpers and React hooks
  - `src/styles` — Global CSS; theme tokens in `tokens.css`
  - `src/client.ts` — Shared `@91/client` instance
  - `tests/` — `node --test` suites (jsdom helpers in `tests/helpers/dom.ts`)
  - `docs/DEVELOPMENT.md` — Development and release details

# Commands

- `BACKEND_PORT=9192 npm run dev` — Start dev server (backend runs separately)
- `npm run lint` — Type check (`tsc --noEmit`)
- `npm test` — Run all tests
- `node --import tsx --import ./tests/helpers/ignore-styles.ts --test tests/<file>.test.ts` — Run a single test file
- `npm run check` — Audit + lint + test
- `npm run build` — Production build (`tsc -b && vite build`)
- `npm run verify` — Run `check` + `build`
- `npm run package` — Build release tarball into `release/` (CI runs `check` and `package`)

# Coding Conventions

- **Single Source of Truth**: Before adding or modifying any state, type, constant, config, or business rule, locate its canonical definition and reuse or derive from it. Never duplicate definitions across files.
- **Vendored SDK**: Do not edit files in `vendor/` directly; consume the API through `src/client.ts`.
- **Styling**: Use plain CSS and reuse design tokens from `src/styles/tokens.css` across both `dark` and `light` themes instead of hardcoding colors/spacing or introducing CSS frameworks. Gate `:hover` rules behind `@media (hover: hover) and (pointer: fine)` and keep `admin.css` lazy-loaded with `AdminLayout`.
- **UI Primitives**: Build interactive components (select, tooltip, popover, menu, dialog, etc.) on Base UI (`@base-ui/react`), wrapped in `src/components/`. Reuse existing wrappers; do not add other headless UI libraries.
- **Language**: Write user-facing UI copy in Simplified Chinese; write code, comments, and commit messages in English.
- **Minimal Diff**: Keep changes scoped to the task; avoid unrelated refactors or formatting churn.
- **Verify Before Finishing**: Run `npm run lint` and `npm test` after code changes, and fix any issues introduced.

# Testing Conventions

Proof of a fix is not automatically a permanent test—verify changes with targeted runs, browser checks, or temporary repros, and delete temporary tests before finishing unless they clear the keep bar below. **Zero new tests is valid and expected** for small fixes, styling/layout/copy tweaks, and behavior already guarded by types or existing suites.

- **Keep Bar (both required)**: Add or extend a permanent test only when (1) `tsc --noEmit` and existing tests would miss a realistic regression, **and** (2) it guards a high-consequence invariant (auth/session/share/referrer boundaries, persistence/URL/scroll sync, async races/cancellation, config YAML/diff integrity, build/preview/PWA contracts) or a core playback, shorts, feed, or admin state/mutation workflow regression.
- **One Layer Only**: Test a behavior once at the lowest layer where it can fail. Exercise pure logic by importing functions directly; render via `tests/helpers/dom.ts` (`render`, `fireEvent`, `act`) only when the behavior depends on React state, DOM/ARIA interaction, or boundary effects (`fetch`, storage, history)—never repeat pure-logic permutations through full page renders, and assert with semantic queries (roles, labels, text, ARIA state) rather than `renderToStaticMarkup` HTML regexes.
- **Hard Exclusions**: Never add permanent tests for source-text or CSS regex/substring checks (`fs` reads of `.ts`, `.tsx`, `.css`, or `node_modules/@91/client`, except non-code artifacts like `index.html`/`public/manifest.webmanifest`/build outputs and repo-wide invariants like PostCSS `:hover` gating or theme token parity), tombstone `assert.doesNotMatch` checks, visual styling/layout/icons/animations/static UI copy (verify in the browser), trivial wrappers or vendored `@91/client` pass-throughs, internal hooks (`useRef`, `useMemo`, `memo`), exact markup structure, or guarantees already enforced by `tsc --noEmit` or React.
- **Keep Cases and Files Tight**: Extend existing feature-scoped test files instead of creating task-scoped files (e.g. `*_fix.test.ts`). Reuse shared helpers (`tests/helpers/dom.ts`) and trim redundant setup, mocks, or permutations rather than bloating tests around a small change.

# Git Commit Conventions

- **Explicit Permission Only**: Never create a Git commit unless the user explicitly asks for one.
- **Scope**: One conceptual change per commit.

## Message Format

- Write in English.
- **Subject**: Imperative, sentence-case, ≤72 characters, no trailing period, no Conventional Commit prefixes (`feat:`, `fix:`, `chore:`, etc.).
- Wrap code identifiers in backticks when helpful.
- **Body** (for non-trivial commits): Use plain-text section headers:
  - `Why:` — Problem or motivation (omit when obvious).
  - `What changed:` — Concise summary of implementation.
  - `Testing:` — Exact commands/checks run, or explicitly state why none were run.
- **Attribution**: When adopting a contributor's issue, diagnosis, or PR, append `Refs #<number>` and `Co-authored-by: <name> <email>` (using the email from their PR commits).

## Example

```text
Persist sidebar collapse state across sessions

What changed:
- Store `sidebarCollapsed` in local storage via the existing `uiPrefs` helper.
- Hydrate initial layout state without causing a hydration mismatch.

Testing:
- Ran `npm run lint` and `npm test`.
- Verified toggle persistence manually in Chrome.
```
