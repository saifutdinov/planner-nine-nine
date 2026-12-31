# PROJECT_GRAPH

```
index.html -> app.js -> model.js   plan, addressing, swap, progress, serialize/parse (pure, tested)
                     -> drag.js    picking up and dropping: mouse, touch grip, keyboard
                     -> fx.js      animations, honours prefers-reduced-motion
style.css   screen    paper.css    print
```

## Addressing
Block `b` and place `i`, both 0..8 row by row, 4 is the middle. `cellRef(b, i)` gives the goal, sub-goal `k` or task `k, t`.
Sub-goal `k` stands in the centre block and in the middle of its own block; both cells show the same record.

## Data
- `planner-nine-nine:v1`: the plan. The same string is the exported file.
- `:copy`: date and content of the last exported file, for the "copy is stale" status.
- `:broken`: stored data that `parse()` refused, kept for a manual rescue.
- All project pages of `saifutdinov.github.io` share one storage, so every key has the prefix.
- `MAX_TEXT` can grow; lowering it makes stored plans unreadable.

## Trust boundary
Storage and imported files are untrusted: size cap, then `parse()`. Text is shown with `textContent` / `value` only.
CSP in `index.html` allows only the site's own scripts and styles, no network requests.

## Flows
- Edit: `setText` -> `changed()` -> save after 300 ms, on card close and on `pagehide`.
- Two tabs: `save()` writes only if the stored string is the one this tab saw last, otherwise it asks.
- Print: `beforeprint` leaves the zoom, switches `paper.css` on for one measurement and lists the cut texts on the next pages.

## Patterns
None beyond modules with injected callbacks (`initDrag`), so `drag.js` knows nothing about the plan.
