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
- **Styling**: Use plain CSS and reuse design tokens from `src/styles/tokens.css` across both `dark` and `light` themes instead of hardcoding colors/spacing or introducing CSS frameworks. Keep `admin.css` lazy-loaded with `AdminLayout`.
- **UI Primitives**: Build interactive components (select, tooltip, popover, menu, dialog, etc.) on Base UI (`@base-ui/react`), wrapped in `src/components/`. Reuse existing wrappers; do not add other headless UI libraries.
- **Language**: Write user-facing UI copy in Simplified Chinese; write code, comments, and commit messages in English.
- **Minimal Diff**: Keep changes scoped to the task; avoid unrelated refactors or formatting churn.
- **Verify Before Finishing**: Run `npm run lint` and `npm test` after code changes, and fix any issues introduced.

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
