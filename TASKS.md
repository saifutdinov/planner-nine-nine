# TASKS

## T-1 Stage 1: grid, editing, ticks, autosave, print - done, the look is approved
Class R2. Branch `feature/planner`.

Acceptance criteria:
- A sub-goal edited in the centre changes in its outer block and the other way round (browser check).
- Data survives a reload; a clean second tab picks changes up; a dirty tab asks instead of overwriting (browser check).
- Unreadable stored data is reported and stays in place until the user agrees to replace it (browser check).
- A long text is visibly cut in the grid and opens in full in a card with editing and the tick (browser check).
- PDF: page 1 holds all 81 cells, texts that do not fit are printed in full after it (PDF with long texts).
- Usable at 360 px and by keyboard only (screenshots, key pass).

Result: `node --test` 9/9; 19 checks in headless Chrome passed (sync, reload, two tabs, broken data, hostile text,
360 px, keyboard); PDF with all texts at the limit has 81 cells on page 1 and all 73 full texts.
Open: a manual print from Safari; `reviewer` and `security-auditor` run once on the whole branch in T-2.

## T-2 Stage 2: drag and drop, block focus, links, counters, export/import, deploy - review
Class R3 (CI, tool pin). Depends on T-1.

- Drag: task with task, sub-goal with sub-goal (whole block); everything else is rejected. Touch and keyboard too.
- Block zoom, links filled by progress, counters over filled tasks only, animation when a block closes.
- JSON export and import (same format as storage) with a size cap, validation and an export reminder.
- `pages.yml` (tests, then deploy of `site/`), `security.yml`, `mise.toml` with the Node version.
- Gates: `reviewer` and `security-auditor` on the whole branch.

Decided by the owner: text limit 600 characters, plain JavaScript (ADR 0001), the CI files, the author email stays in the history.
Known, low: a push to `main` deploys even if `security.yml` fails; revisit with the first dependency.
Built: everything. `node --test` 15/15, `node e2e/check.mjs` 23/23. The workflows have never run: there is no remote yet.
Open gates: `reviewer` and `security-auditor` (opus) on the final diff.
Next, by the owner: create the public repository, push `main`, set Settings > Pages > Source to "GitHub Actions". Then push `feature/planner`, open a draft PR, merge, check the live page.
Not checked: Safari (print, touch), Firefox.
