// Animations only: every function leaves the page in its final state right away.

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(.2, .8, .2, 1)';

// Moves an element from an old rectangle to the place it already takes.
export function fly(el, from, duration = 280) {
  const to = el.getBoundingClientRect();
  if (calm.matches || !to.width || !to.height) return;
  const start = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
  const frame = { transformOrigin: '0 0', zIndex: 3 };
  el.animate([{ ...frame, transform: start }, { ...frame, transform: 'none' }], { duration, easing: EASE });
}

// Cells jump one after another, starting from `origin`.
export function wave(cells, origin) {
  if (calm.matches) return;
  for (const { el, row, col } of cells) {
    const distance = Math.hypot(row - origin.row, col - origin.col);
    el.animate(
      [{ transform: 'none', zIndex: 3 }, { transform: 'scale(1.09)', zIndex: 3 }, { transform: 'none', zIndex: 3 }],
      { duration: 420, delay: distance * 70, easing: 'ease-in-out' },
    );
  }
}

// A dot runs through the middles of the given elements, then the last one bumps.
export function spark(grid, stops, k) {
  if (calm.matches) return;
  const base = grid.getBoundingClientRect();
  const frames = stops.map((el) => {
    const box = el.getBoundingClientRect();
    return { transform: `translate(${box.left - base.left + box.width / 2}px, ${box.top - base.top + box.height / 2}px)` };
  });
  const dot = document.createElement('i');
  dot.className = 'spark';
  dot.dataset.k = k;
  grid.append(dot);
  dot.animate(frames, { duration: 260 * (stops.length - 1), easing: 'ease-in-out' }).onfinish = () => {
    dot.remove();
    stops.at(-1).animate([{ transform: 'none' }, { transform: 'scale(1.07)' }, { transform: 'none' }], { duration: 260 });
  };
}
