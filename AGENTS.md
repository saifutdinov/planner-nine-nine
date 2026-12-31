# AGENTS.md - planner-nine-nine

A static page for a 9x9 goal planner: one goal, 8 sub-goals, 64 tasks. Work items: `TASKS.md`.
How it works: `PROJECT_GRAPH.md`. Decisions: `docs/adr/`.

## Layout
- `site/` is the whole published page. Nothing outside it is deployed.
- `site/model.js`: pure logic (plan, cell addressing, serialization). No DOM, no storage.
- `site/app.js`: DOM, storage, zoom, files, printing.
- `site/drag.js`: moving cells. `site/fx.js`: animations.
- `site/paper.css`: the printed page; `app.js` also switches it on for a moment to find texts that do not fit.
- `test/`: `node --test`, covers `model.js`. `e2e/`: browser checks without dependencies.

## Rules
- Plain JavaScript, no build step, no dependencies (ADR 0001). Propose one before adding it.
- A sub-goal is stored once and drawn twice. Never store the copy.
- User text reaches the page only through `textContent` or `value`, never `innerHTML`.
- Everything read from storage or a file goes through `parse()`.
- UI text in Russian; code, commits and agent docs in English. No em dashes anywhere.

## Commands
- Run: `python3 -m http.server 8099 --directory site`
- Test: `node --test`, then `node e2e/check.mjs` (needs Chrome; not in CI; `1/3`, `2/3`, `3/3` run parts side by side)
