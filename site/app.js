import {
  MAX_TEXT, MAX_FILE_BYTES, emptyPlan, isEmpty, cellRef, step, getText, setText, setDone,
  canSwap, swap, progress, isClosed, serialize, parse,
} from './model.js';
import { ARROWS, initDrag } from './drag.js';
import { fly, spark, wave } from './fx.js';

// Every project page of the same GitHub Pages host shares one storage, hence the prefix.
const KEY = 'planner-nine-nine:v1';
const COPY_KEY = `${KEY}:copy`; // { at, stale } of the last exported file
const GUTTER = 2.4; // percent of the grid, same as --gutter in style.css
const SAVE_DELAY = 300;

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const grid = $('grid');
const phone = matchMedia('(max-width: 760px)');
const say = (text) => { $('say').textContent = text; };

function make(tag, className, parent) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  parent?.append(el);
  return el;
}

/* ---------- storage ---------- */

let plan = emptyPlan();
let lastSeen = null; // the stored string this tab knows about
let dirty = false;
let asking = false; // a question about the stored plan is open: nothing is written until it is answered
let timer = 0;

function setStatus(text, bad = false) {
  $('status').textContent = text;
  $('status').classList.toggle('bad', bad);
}

function hideNotice() {
  $('notice').hidden = true;
  delete $('notice').dataset.untilEdit;
}

function notice(text, actions, { untilEdit = false } = {}) {
  hideNotice();
  if (untilEdit) $('notice').dataset.untilEdit = '';
  $('notice').querySelector('p').textContent = text;
  const buttons = actions.map(([label, run]) => {
    const el = button('', null, '');
    el.textContent = label;
    el.onclick = () => {
      hideNotice();
      run();
      const next = $('notice').hidden ? cells.find(({ open }) => open.tabIndex === 0).open : $('notice').querySelector('button');
      next.focus({ preventScroll: true });
    };
    return el;
  });
  $('notice').querySelector('.actions').replaceChildren(...buttons);
  $('notice').hidden = false;
}

const nothing = () => {};

function readable(stored) {
  try {
    return parse(stored);
  } catch {
    return null;
  }
}

function readCopy() {
  try {
    const copy = JSON.parse(localStorage.getItem(COPY_KEY));
    return Number.isFinite(copy?.at) ? copy : null;
  } catch {
    return null; // an unreadable note is the same as no note
  }
}

// The browser may drop its storage, so the status tells how fresh the copy in a file is.
function showSaved() {
  const where = 'Хранится только в этом браузере';
  const copy = readCopy();
  if (isEmpty(plan)) setStatus(where);
  else if (!copy) setStatus(`${where}, копии в файле нет`);
  else {
    const day = new Date(copy.at).toLocaleDateString('ru', { day: 'numeric', month: 'long' });
    setStatus(copy.stale ? `Сохранено. После выгрузки файла (${day}) план изменился` : `Сохранено. Файл выгружен ${day}`);
  }
}

function adopt(next, stored) {
  clearTimeout(timer);
  plan = next;
  lastSeen = stored;
  dirty = false;
  asking = false;
  hideNotice();
  showSaved();
  refreshAll();
}

// Keeps the plan of this tab, whatever the storage holds now.
function keep() {
  asking = false;
  dirty = true;
  try {
    lastSeen = localStorage.getItem(KEY);
  } catch { /* save() reports it */ }
  save();
}

function ask(stored) {
  if (stored === serialize(plan)) { // the same plan got there another way: nothing to choose
    adopt(plan, stored);
    return;
  }
  const other = stored === null ? null : readable(stored);
  const rescue = ['Скачать его', () => { download(stored, 'planner-9x9-broken.txt'); ask(stored); }];
  asking = true;
  setStatus('Не сохранено: ответьте на вопрос ниже', true);
  if (other) {
    notice('План изменён в другой вкладке. Какой оставить?', [['Взять оттуда', () => adopt(other, stored)], ['Оставить этот', keep]]);
  } else if (stored !== null && isEmpty(plan)) {
    notice('Сохранённый план не читается. Пока вы не начнёте новый, он останется в браузере.', [rescue, ['Начать новый', keep]]);
  } else {
    const startEmpty = () => {
      adopt(emptyPlan(), stored);
      if (stored !== null) ask(stored); // clearing the screen is not yet a yes to losing the stored value
    };
    const choices = [['Сохранить этот', keep], ['Начать пустой', startEmpty]];
    if (stored === null) notice('Сохранённый план стёрт. Здесь он ещё цел.', choices);
    else notice('Сохранённый план не читается. Здесь он ещё цел.', [...choices, rescue]);
  }
}

// Something was stored by another tab or page, or this page has just opened.
function follow() {
  let stored;
  try {
    stored = localStorage.getItem(KEY);
  } catch {
    setStatus('Браузер не даёт сохранять: план пропадёт после закрытия', true);
    return;
  }
  if (stored === lastSeen && !asking) {
    showSaved();
    return;
  }
  const other = stored === null ? null : readable(stored);
  if (other && !dirty) adopt(other, stored);
  else if (stored === null && isEmpty(plan)) adopt(emptyPlan(), null);
  else {
    dirty = dirty || !isEmpty(plan);
    ask(stored);
  }
}

function save() {
  clearTimeout(timer);
  if (!dirty || asking) return;
  try {
    const stored = localStorage.getItem(KEY);
    if (stored !== lastSeen) {
      ask(stored);
      return;
    }
    const text = serialize(plan);
    localStorage.setItem(KEY, text);
    dirty = false;
    lastSeen = text;
    const copy = readCopy();
    if (copy && !copy.stale && text !== stored) localStorage.setItem(COPY_KEY, JSON.stringify({ at: copy.at, stale: true }));
    showSaved();
  } catch {
    if (dirty) setStatus('Не сохранилось: браузер не даёт места', true);
  }
}

function changed() {
  if ('untilEdit' in $('notice').dataset) hideNotice();
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(save, SAVE_DELAY);
}

addEventListener('pagehide', save);
addEventListener('beforeunload', (event) => {
  save();
  if (dirty && !isEmpty(plan)) event.preventDefault();
});
addEventListener('storage', (event) => { if (event.key === KEY || event.key === null) follow(); });

/* ---------- grid ---------- */

const cells = []; // { b, i, row, col, ref, el, span, open, tick, grip, pill }
const blocks = [];
const links = []; // by k: { base, fill, from, to }
let zoom = null; // the enlarged block

const placeholder = ({ kind, k, t }) => {
  if (kind === 'goal') return 'Главная цель';
  return kind === 'sub' ? `Подцель ${k + 1}` : `${t + 1}`;
};

function title(ref) {
  if (ref.kind === 'goal') return 'Главная цель';
  if (ref.kind === 'sub') return `Подцель ${ref.k + 1}`;
  const parent = getText(plan, { kind: 'sub', k: ref.k }).trim();
  return `${parent || `Подцель ${ref.k + 1}`}: дело ${ref.t + 1}`;
}

const ringCell = (k) => cells.find((cell) => cell.b === 4 && cell.ref.k === k);
const headCell = (k) => cells.find((cell) => cell.b !== 4 && cell.ref.kind === 'sub' && cell.ref.k === k);

function neighbour(from, [rows, cols], fits = () => true) {
  for (let row = from.row + rows, col = from.col + cols; ; row += rows, col += cols) {
    const cell = cells.find((other) => other.row === row && other.col === col);
    if (!cell || (zoom !== null && cell.b !== zoom)) return null;
    if (fits(cell)) return cell;
  }
}

function drawLinks() {
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  svg.id = 'links';
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const block = (100 - 2 * GUTTER) / 3;
  // From the outer block's edge to the edge of the centre block, along each axis.
  const outer = [block - 0.6, 50, 100 - block + 0.6];
  const inner = [block + GUTTER + 0.6, 50, 100 - block - GUTTER - 0.6];
  for (let b = 0; b < 9; b++) {
    if (b === 4) continue;
    const [x, y] = [b % 3, Math.floor(b / 3)];
    const { k } = cellRef(b, 4);
    const link = { from: [outer[x], outer[y]], to: [inner[x], inner[y]] };
    for (const part of ['base', 'fill']) {
      const line = document.createElementNS(svgNs, 'line');
      line.setAttribute('class', part);
      line.dataset.k = k;
      stretch(line, link, 1);
      svg.append(line);
      link[part] = line;
    }
    links[k] = link;
  }
  grid.append(svg);
}

// The filled part grows from the block towards the goal.
function stretch(line, { from, to }, share) {
  const at = (axis) => from[axis] + (to[axis] - from[axis]) * share;
  const ends = { x1: from[0], y1: from[1], x2: at(0), y2: at(1) };
  for (const [name, value] of Object.entries(ends)) line.setAttribute(name, value);
}

function button(className, parent, label) {
  const el = make('button', className, parent);
  el.type = 'button';
  if (label) el.setAttribute('aria-label', label);
  return el;
}

function build() {
  drawLinks();
  for (let b = 0; b < 9; b++) {
    const block = make('section', 'block', grid);
    const [blockRow, blockCol] = [Math.floor(b / 3), b % 3];
    block.style.gridArea = `${blockRow + 1} / ${blockCol + 1}`; // an enlarged block leaves its place free
    if (b !== 4) block.dataset.k = cellRef(b, 4).k;
    blocks.push(block);
    for (let i = 0; i < 9; i++) {
      const ref = cellRef(b, i);
      const el = make('div', `cell ${ref.kind}`, block);
      if (ref.kind !== 'goal') el.dataset.k = ref.k;
      const text = make('div', 'text', el);
      text.setAttribute('aria-hidden', 'true');
      const cell = { b, i, row: blockRow * 3 + Math.floor(i / 3), col: blockCol * 3 + (i % 3), ref, el, span: make('span', '', text) };
      cell.open = button('open', el);
      cell.open.onclick = () => (phone.matches && zoom === null ? zoomTo(b) : openCard(cell));
      if (ref.kind === 'task') {
        cell.tick = make('input', 'tick', el);
        cell.tick.type = 'checkbox';
        cell.tick.onchange = () => tick(ref, cell.tick.checked);
      }
      if (ref.kind !== 'goal') cell.grip = button('grip', el);
      if (i === 4) {
        el.classList.add('middle');
        cell.pill = button('pill', el);
        cell.pill.onclick = () => zoomTo(zoom === b ? null : b);
      }
      cells.push(cell);
    }
  }
}

// One cell at a time is reachable with Tab; arrows move between cells.
function rove(cell) {
  for (const other of cells) {
    for (const part of [other.open, other.tick, other.grip, other.pill]) if (part) part.tabIndex = other === cell ? 0 : -1;
  }
}

function light(cell) {
  const on = (k) => cell !== null && (cell.ref.kind === 'goal' || cell.ref.k === k);
  links.forEach(({ base, fill }, k) => {
    for (const el of [base, fill, ringCell(k).el, headCell(k).el]) el.classList.toggle('lit', on(k));
  });
}

function measure(list) {
  for (const { el } of list) el.classList.remove('cut');
  const cut = list.filter(({ el, span }) => !el.classList.contains('empty') && span.scrollHeight > span.clientHeight + 1);
  for (const { el } of cut) el.classList.add('cut');
  return cut;
}

function draw({ ref, el, span, open, grip, tick: box }) {
  const text = getText(plan, ref);
  const empty = text.trim() === '';
  const done = ref.kind === 'task' && plan.subs[ref.k].tasks[ref.t].done;
  span.textContent = empty ? placeholder(ref) : text;
  el.classList.toggle('empty', empty);
  el.classList.toggle('full', !empty);
  el.classList.toggle('done', done);
  el.classList.toggle('short', text.length <= 24);
  el.classList.toggle('long', text.length > 70);
  open.setAttribute('aria-label', `${title(ref)}. ${empty ? 'Пусто' : text}`);
  grip?.setAttribute('aria-label', `Переместить: ${text || title(ref)}`);
  if (box) {
    box.checked = done;
    box.setAttribute('aria-label', `Сделано: ${text}`);
  }
}

function drawProgress() {
  const label = ({ done, total }) => `${done} из ${total}`;
  links.forEach((link, k) => {
    const { done, total } = progress(plan, k);
    stretch(link.fill, link, total ? done / total : 0);
    link.fill.classList.toggle('none', done === 0);
    blocks[headCell(k).b].classList.toggle('closed', isClosed(plan, k));
    ringCell(k).el.classList.toggle('closed', isClosed(plan, k));
  });
  for (const { b, ref, pill } of cells) {
    if (!pill) continue;
    const count = label(progress(plan, ref.k));
    pill.textContent = count;
    pill.setAttribute('aria-label', `${zoom === b ? 'Показать весь план' : 'Приблизить'}: ${title(ref)}, сделано ${count}`);
  }
}

function hint() {
  const { goal, subs } = plan;
  const left = subs.filter((sub) => !sub.text.trim()).length;
  if (!goal.trim()) return 'Начните с центра: напишите главную цель';
  if (left > 0) return `Через что к ней прийти? Осталось подцелей: ${left}`;
  const { done, total } = progress(plan);
  if (total < 64) return `Разложите подцели на дела. Свободно клеток: ${64 - total}`;
  return done === total ? 'Все 64 дела сделаны' : 'План готов. Отмечайте сделанное';
}

function refresh(ref) {
  // A sub-goal's name is part of its tasks' labels, so the whole branch is redrawn.
  const list = cells.filter((cell) => cell.ref.k === ref.k);
  list.forEach(draw);
  measure(list);
  drawProgress();
  $('hint').textContent = hint();
}

function refreshAll() {
  cells.forEach(draw);
  measure(cells);
  drawProgress();
  $('hint').textContent = hint();
  if (card.open) fillCard();
}

// Celebrations wait until the card stops covering the grid.
const waiting = { ref: null, closed: new Set() };

function tick(ref, done) {
  const wasClosed = isClosed(plan, ref.k);
  setDone(plan, ref, done);
  changed();
  refresh(ref);
  if (!done) return;
  const closed = !wasClosed && isClosed(plan, ref.k);
  if (!card.open) {
    celebrate(ref, closed ? [ref.k] : []);
    return;
  }
  waiting.ref = ref;
  if (closed) waiting.closed.add(ref.k);
}

function celebrateWaiting() {
  const { ref, closed } = waiting;
  if (ref) celebrate(ref, [...closed].filter((k) => isClosed(plan, k)));
  waiting.ref = null;
  closed.clear();
}

function celebrate(ref, closed) {
  const from = cells.find((cell) => cell.ref.kind === 'task' && cell.ref.k === ref.k && cell.ref.t === ref.t);
  const head = headCell(ref.k);
  const goal = cells[4 * 9 + 4];
  if (plan.subs[ref.k].tasks[ref.t].done) {
    spark(grid, zoom === null ? [from.el, head.el, ringCell(ref.k).el, goal.el] : [from.el, head.el], ref.k);
  }
  if (closed.length === 0) return;
  if (links.every((_, k) => isClosed(plan, k))) {
    wave(cells, goal);
    say('Все блоки закрыты.');
    return;
  }
  for (const k of closed) wave(cells.filter((cell) => cell.b === headCell(k).b), headCell(k));
  say(`Закрыто: ${closed.map((k) => getText(plan, headCell(k).ref) || title(headCell(k).ref)).join(', ')}.`);
}

/* ---------- block zoom ---------- */

function zoomTo(b, { animate = true, focus = true } = {}) {
  if (b === zoom) return;
  const last = zoom;
  const block = blocks[b ?? last];
  const from = block.getBoundingClientRect();
  zoom = b;
  blocks.forEach((el, n) => {
    el.classList.toggle('near', n === b);
    el.inert = b !== null && n !== b;
  });
  grid.classList.toggle('zoomed', b !== null);
  $('back').hidden = b === null;
  measure(cells);
  drawProgress();
  if (animate) fly(block, from);
  if (focus) {
    const middle = cells[(b ?? last) * 9 + 4];
    rove(middle);
    middle.open.focus({ preventScroll: true });
  }
}

$('back').onclick = () => zoomTo(null);
grid.onclick = (event) => { if (event.target === grid) zoomTo(null); };
addEventListener('keydown', (event) => { if (event.key === 'Escape' && !card.open) zoomTo(null); });

const cellOf = (el) => cells.find((cell) => cell.el === el.closest?.('.cell')) ?? null;
grid.addEventListener('pointerover', (event) => light(cellOf(event.target)));
grid.addEventListener('pointerleave', () => light(cellOf(document.activeElement)));
grid.addEventListener('focusin', (event) => {
  const cell = cellOf(event.target);
  if (cell) rove(cell);
  light(cell);
});
grid.addEventListener('focusout', () => light(null));
grid.addEventListener('keydown', (event) => {
  if (!(event.key in ARROWS) || !event.target.matches('.open')) return;
  event.preventDefault();
  neighbour(cellOf(event.target), ARROWS[event.key])?.open.focus();
});

/* ---------- moving ---------- */

function drop(cell, target, from) {
  const box = (el) => el.getBoundingClientRect();
  const flights = [];
  if (cell.ref.kind === 'task') {
    flights.push([target.el, from], [cell.el, box(target.el)]);
  } else {
    const pairs = [ringCell, headCell].map((find) => [find(cell.ref.k), find(target.ref.k)]);
    const [ring, heads] = [pairs[0].map(({ el }) => el), pairs[1].map(({ b }) => blocks[b])];
    for (const [one, two] of [ring, heads]) flights.push([two, box(one)], [one, box(two)]);
  }
  swap(plan, cell.ref, target.ref);
  changed();
  refreshAll();
  for (const [el, rect] of flights) fly(el, rect);
  target.grip.focus({ preventScroll: true });
  say(`Поменялись местами: ${title(cell.ref)} и ${title(target.ref)}.`);
}

/* ---------- file ---------- */

function download(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = make('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function exportFile() {
  if (asking && isEmpty(plan)) { // nothing to export yet, the question is about the stored plan
    $('notice').querySelector('button').focus();
    return;
  }
  save();
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
  download(serialize(plan), `planner-9x9-${day}.json`);
  if (dirty || asking) return; // the status already says that the plan is not stored
  try {
    localStorage.setItem(COPY_KEY, JSON.stringify({ at: now.getTime(), stale: false }));
  } catch { /* the file is on its way, only the note about it is not kept */ }
  showSaved();
}

async function importFile(file) {
  // A question about the stored plan may come up at any step here. It must stay open: nothing is saved until it is answered.
  const tell = (...args) => { if (!asking) notice(...args); };
  let next;
  try {
    if (file.size > MAX_FILE_BYTES) throw new Error('Too big');
    next = parse(await file.text());
  } catch {
    tell('Файл не подходит. Нужен план, сохранённый здесь кнопкой «Сохранить файл».', [['Понятно', nothing]]);
    return;
  }
  const replaceWith = (other) => {
    plan = other;
    changed();
    refreshAll();
    save();
  };
  const accept = () => {
    save(); // a conflict with another tab comes first: its question replaces this one
    if (asking) return;
    const before = plan;
    replaceWith(next);
    tell('План из файла открыт.', [['Вернуть прежний', () => replaceWith(before)], ['Понятно', nothing]], { untilEdit: true });
  };
  if (isEmpty(plan)) accept();
  else tell('Заменить текущий план планом из файла?', [['Заменить', accept], ['Оставить текущий', nothing]]);
}

$('export').onclick = exportFile;
$('import').onclick = () => {
  if (asking) $('notice').querySelector('button').focus();
  else $('file').click();
};
$('file').onchange = () => {
  const [file] = $('file').files;
  $('file').value = ''; // the same file can be chosen again
  if (file && !asking) importFile(file);
};

/* ---------- card ---------- */

const card = $('card');
const cardText = $('card-text');
const cardDone = $('card-done').querySelector('input');
let current = null;

const showCount = () => {
  const left = MAX_TEXT - cardText.value.length;
  $('card-count').textContent = left <= 60 ? `Осталось знаков: ${left}` : '';
};

function fillCard() {
  const { ref } = current;
  const text = getText(plan, ref);
  if (ref.kind === 'goal') delete card.dataset.k;
  else card.dataset.k = ref.k;
  $('card-title').textContent = title(ref);
  if (cardText.value !== text) cardText.value = text;
  $('card-done').hidden = ref.kind !== 'task';
  cardDone.checked = ref.kind === 'task' && plan.subs[ref.k].tasks[ref.t].done;
  cardDone.disabled = text.trim() === '';
  $('card-prev').disabled = !step(current, -1);
  $('card-next').disabled = !step(current, 1);
  showCount();
}

function placeCard() {
  const from = current.el.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = card;
  const fit = (start, size, room) => Math.max(8, Math.min(start, room - size - 8));
  const left = fit(from.left + from.width / 2 - width / 2, width, root.clientWidth);
  // On a phone the keyboard takes the bottom half, so the card stays at the top.
  const top = root.clientWidth <= 760 ? 8 : fit(from.top + from.height / 2 - height / 2, height, innerHeight);
  card.style.left = `${left}px`;
  card.style.top = `${top}px`;
  return from;
}

function openCard(cell) {
  current = cell;
  if (zoom !== null && zoom !== cell.b) zoomTo(cell.b, { animate: false, focus: false });
  cell.el.scrollIntoView({ block: 'nearest' });
  fillCard();
  if (!card.open) card.showModal();
  fly(card, placeCard(), 200);
  cardText.focus();
  cardText.setSelectionRange(cardText.value.length, cardText.value.length);
}

function go(dir) {
  const next = step(current, dir);
  if (next) openCard(cells[next.b * 9 + next.i]);
  else card.close();
}

cardText.maxLength = MAX_TEXT;
cardText.oninput = () => {
  setText(plan, current.ref, cardText.value);
  changed();
  refresh(current.ref);
  fillCard();
};
cardText.onkeydown = (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  go(1);
};
cardDone.onchange = () => tick(current.ref, cardDone.checked);
$('card-prev').onclick = () => go(-1);
$('card-next').onclick = () => go(1);
$('card-close').onclick = () => card.close();
card.onclick = (event) => { if (event.target === card) card.close(); };
card.onclose = () => {
  save();
  current.open.focus();
  celebrateWaiting();
};

/* ---------- print ---------- */

// Full texts of the cells that are cut on paper, grouped under their sub-goal.
function fillDetails(cut) {
  const details = $('details');
  details.replaceChildren();
  let group = null;
  const seen = new Set();
  const order = [...cut].sort((a, b) => (a.ref.k ?? -1) - (b.ref.k ?? -1) || (a.ref.t ?? -1) - (b.ref.t ?? -1));
  for (const { ref } of order) {
    const id = JSON.stringify(ref);
    if (seen.has(id)) continue;
    seen.add(id);
    if (group !== (ref.k ?? -1)) {
      group = ref.k ?? -1;
      const head = make('h2', '', details);
      if (ref.kind === 'goal') head.textContent = 'Главная цель';
      else {
        head.dataset.k = ref.k;
        head.textContent = getText(plan, { kind: 'sub', k: ref.k }).trim() || `Подцель ${ref.k + 1}`;
      }
    }
    if (ref.kind !== 'sub') make('p', '', details).textContent = getText(plan, ref);
  }
  details.hidden = cut.length === 0;
}

let zoomBeforePrint = null;
addEventListener('beforeprint', () => {
  zoomBeforePrint = zoom;
  zoomTo(null, { animate: false, focus: false });
  $('paper').media = 'all';
  // A text cut on either common paper is listed: the page cannot know which one is in the printer.
  const cut = new Set();
  for (const width of ['281mm', '263mm']) { // A4 and Letter, landscape, minus the margins
    grid.style.setProperty('--paper-width', width);
    measure(cells).forEach((cell) => cut.add(cell));
  }
  cut.forEach(({ el }) => el.classList.add('cut'));
  fillDetails([...cut]);
  $('paper').media = 'print';
});
addEventListener('afterprint', () => {
  measure(cells);
  zoomTo(zoomBeforePrint, { animate: false, focus: false });
});
$('print').onclick = () => print();

/* ---------- start ---------- */

build();
rove(cells[4 * 9 + 4]);
initDrag({ grid, cells, neighbour, onDrop: drop, say, canDrop: canSwap, name: ({ ref }) => getText(plan, ref) || title(ref) });
refreshAll();
follow();
new ResizeObserver(() => measure(cells)).observe(grid);
