# 0001. Plain JavaScript, no build, no dependencies

Status: accepted by the owner, 2026-12-31. Applies to this project only.

## Context
One static page on GitHub Pages. The owner's general rule for new code is strict TypeScript, which needs a build step.

## Decision
ES modules in plain JavaScript, served as written. Tests use `node --test`. PDF is the browser's own print dialog.

## Rejected
- TypeScript with a bundler: types for about 900 lines of code in exchange for a build, a lockfile and dependency updates.
- A PDF library: hundreds of kilobytes, and Cyrillic fonts to embed, for what print styles already do.

## Consequences
- No type checker: shapes are guarded by `parse()` and the model tests.
- Reopen this if the page needs a dependency or a second developer.
