// Picks a cell up and drops it on another one.
// Mouse: drag the whole cell. Touch: drag the grip, so the page still scrolls. Keyboard: Space on the grip.

export const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
const THRESHOLD = 6; // px before a press becomes a drag

// However a drag ends, the browser still sends a click to the pressed button: it must not open the card.
function swallowClick(source) {
  const listeners = new AbortController();
  const { signal } = listeners;
  const done = () => setTimeout(() => listeners.abort());
  source.addEventListener('click', (event) => { event.stopImmediatePropagation(); event.preventDefault(); }, { capture: true, signal });
  for (const type of ['pointerup', 'pointercancel', 'pointerdown']) addEventListener(type, done, { signal, capture: true });
}

export function initDrag({ grid, cells, canDrop, neighbour, name, onDrop, say }) {
  let held = null; // { cell, target, stop }
  let pressed = false; // one mouse button or finger at a time

  function aim(target) {
    held.target?.el.classList.remove('target');
    held.target = target;
    target?.el.classList.add('target');
  }

  function take(cell, stop) {
    held = { cell, target: null, stop };
    cell.el.classList.add('held');
    cell.el.parentElement.classList.add('lifted');
    grid.dataset.held = cell.ref.kind;
  }

  function release(drop) {
    const { cell, target, stop } = held;
    const from = cell.el.getBoundingClientRect();
    aim(null);
    held = null;
    stop();
    cell.el.style.transform = '';
    cell.el.classList.remove('held');
    cell.el.parentElement.classList.remove('lifted');
    delete grid.dataset.held;
    if (drop && target) onDrop(cell, target, from);
    return drop && target !== null;
  }

  function press(cell, event) {
    if (event.button !== 0 || held || pressed) return;
    const source = event.currentTarget;
    const start = { x: event.clientX, y: event.clientY };
    const listeners = new AbortController();
    const on = (type, run) => source.addEventListener(type, (next) => { if (next.pointerId === event.pointerId) run(next); }, { signal: listeners.signal });
    const stop = () => {
      listeners.abort();
      pressed = false;
    };
    const finish = (drop) => (held ? release(drop) : stop());
    pressed = true;
    source.setPointerCapture(event.pointerId);

    on('pointermove', (move) => {
      if ((move.buttons & 1) === 0) { // the release happened where the page could not see it
        finish(false);
        return;
      }
      const [dx, dy] = [move.clientX - start.x, move.clientY - start.y];
      if (!held) {
        if (Math.hypot(dx, dy) < THRESHOLD) return;
        take(cell, stop);
        swallowClick(source);
      }
      cell.el.style.transform = `translate(${dx}px, ${dy}px)`;
      const under = document.elementFromPoint(move.clientX, move.clientY)?.closest('.cell');
      const hit = cells.find(({ el }) => el === under);
      aim(hit && canDrop(cell.ref, hit.ref) ? hit : null);
    });
    on('pointerup', () => finish(true));
    on('pointercancel', () => finish(false));
    on('lostpointercapture', () => finish(false));
  }

  function key(cell, event) {
    const act = event.key === ' ' || event.key === 'Enter';
    if (!held && !act) return;
    if (event.key !== 'Tab') event.preventDefault();
    if (!held) {
      take(cell, () => {});
      say(`Взято: ${name(cell)}. Стрелки выбирают место, пробел меняет местами, Esc отменяет.`);
    } else if (act) {
      if (!release(true)) say('Осталось на месте.');
    } else if (event.key in ARROWS) {
      const next = neighbour(held.target ?? cell, ARROWS[event.key], (other) => other === cell || canDrop(cell.ref, other.ref));
      if (next) {
        aim(next === cell ? null : next);
        say(next === cell ? 'Исходное место.' : `Поменять с: ${name(next)}`);
      }
    }
  }

  addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !held) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    release(false);
    say('Перенос отменён.');
  }, { capture: true });

  for (const cell of cells) {
    if (!cell.grip) continue;
    cell.grip.addEventListener('pointerdown', (event) => press(cell, event));
    cell.grip.addEventListener('keydown', (event) => key(cell, event));
    cell.grip.addEventListener('blur', () => { if (held?.cell === cell) release(false); });
    cell.open.addEventListener('pointerdown', (event) => { if (event.pointerType === 'mouse') press(cell, event); });
  }
}
