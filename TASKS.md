# TASKS

## T-1 Stage 1: grid, editing, ticks, autosave, print - done, the look is approved
Class R2. Branch `feature/planner`.

Acceptance criteria:
- A sub-goal edited in the centre changes in its outer block and the other way round (browser check).
- Data survives a reload; a clean second tab picks changes up; a dirty tab asks instead of overwriting (browser check).
- Unreadable stored data is kept under a backup key and reported (tests + browser check).
- A long text is visibly cut in the grid and opens in full in a card with editing and the tick (browser check).
- PDF: page 1 holds all 81 cells, texts that do not fit are printed in full after it (PDF with long texts).
- Usable at 360 px and by keyboard only (screenshots, key pass).

Result: `node --test` 9/9; 19 checks in headless Chrome passed (sync, reload, two tabs, broken data, hostile text,
360 px, keyboard); PDF with all texts at the limit has 81 cells on page 1 and all 73 full texts.
Open: a manual print from Safari; `reviewer` and `security-auditor` run once on the whole branch in T-2.


## T-2 Stage 2: drag and drop, block focus, links, counters, export/import, deploy - in-progress
Class R3 (CI, tool pin). Depends on T-1.

- Drag: task with task, sub-goal with sub-goal (whole block); everything else is rejected. Touch and keyboard too.
- Block zoom, links filled by progress, counters over filled tasks only, animation when a block closes.
- JSON export and import (same format as storage) with a size cap, validation and an export reminder.
- `pages.yml` (tests, then deploy of `site/`), `security.yml`, `mise.toml` with the Node version.
- Gates: `reviewer` and `security-auditor` on the whole branch.

Decided by the owner: text limit 600 characters, plain JavaScript (ADR 0001).
Built: everything except CI. `node --test` 15/15, browser checks in Chrome pass.
Blocked: `.github/workflows/*` and `mise.toml` need the owner's separate yes (R3 guard).
Next: gates on the branch, then CI after the yes, then the owner creates the repository and pushes `main`.
