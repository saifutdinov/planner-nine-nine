import { MAX_TEXT, emptyPlan, cellRef, step, getText, setText, setDone, serialize, parse } from './model.js';

// Every project page of the same GitHub Pages host shares one storage, hence the prefix.
const KEY = 'planner-nine-nine:v1';
const BROKEN_KEY = `${KEY}:broken`;
const GUTTER = 2.4; // percent of the grid, same as --gutter in style.css
const SAVE_DELAY = 300;

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const grid = $('grid');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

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
let timer = 0;

function setStatus(text, bad = false) {
  $('status').textContent = text;
  $('status').classList.toggle('bad', bad);
}

function notice(text, actions = []) {
  $('notice').querySelector('p').textContent = text;
  const buttons = actions.map(([label, run]) => {
    const button = make('button');
    button.type = 'button';
    button.textContent = label;
    button.onclick = () => { $('notice').hidden = true; run(); };
    return button;
  });
  $('notice').querySelector('.actions').replaceChildren(...buttons);
  $('notice').hidden = false;
}

function adopt(stored) {
  dirty = false;
  clearTimeout(timer);
  $('notice').hidden = true;
  let broken = false;
  try {
    plan = stored === null ? emptyPlan() : parse(stored);
  } catch {
    plan = emptyPlan();
    broken = true;
    localStorage.setItem(BROKEN_KEY, stored);
  }
  lastSeen = stored; // only after the copy is safe: save() refuses to write over an unknown string
  if (broken) {
    notice('Сохранённый план не читается. Его копия осталась в этом браузере, здесь начат новый.', [['Понятно', () => {}]]);
  }
}

function load() {
  try {
    adopt(localStorage.getItem(KEY));
    setStatus('Хранится только в этом браузере');
  } catch {
    setStatus('Браузер не даёт сохранять: план пропадёт после закрытия', true);
  }
}

function askWhichPlan() {
  notice('План изменён в другой вкладке. Какой оставить?', [
    ['Взять оттуда', () => { load(); refreshAll(); }],
    ['Оставить этот', () => { lastSeen = localStorage.getItem(KEY); save(); }],
  ]);
}

function save() {
  clearTimeout(timer);
  if (!dirty) return;
  try {
    if (localStorage.getItem(KEY) !== lastSeen) {
      askWhichPlan();
      return;
    }
    const text = serialize(plan);
    localStorage.setItem(KEY, text);
    lastSeen = text;
    dirty = false;
    setStatus('Сохранено в этом браузере');
  } catch {
    setStatus('Не сохранилось: браузер не даёт места', true);
  }
}

function changed() {
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(save, SAVE_DELAY);
}

addEventListener('pagehide', save);
addEventListener('storage', (event) => {
  if (event.key !== KEY && event.key !== null) return;
  if (dirty) {
    askWhichPlan();
    return;
  }
  load();
  refreshAll();
});

/* ---------- grid ---------- */

const cells = []; // { b, i, ref, el, span, open, tick }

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
    const line = document.createElementNS(svgNs, 'line');
    const ends = { x1: inner[x], y1: inner[y], x2: outer[x], y2: outer[y] };
    for (const [name, value] of Object.entries(ends)) line.setAttribute(name, value);
    line.dataset.k = cellRef(b, 4).k;
    svg.append(line);
  }
  grid.append(svg);
}

function build() {
  drawLinks();
  for (let b = 0; b < 9; b++) {
    const block = make('section', 'block', grid);
    for (let i = 0; i < 9; i++) {
      const ref = cellRef(b, i);
      const el = make('div', `cell ${ref.kind}`, block);
      if (ref.kind !== 'goal') el.dataset.k = ref.k;
      const text = make('div', 'text', el);
      text.setAttribute('aria-hidden', 'true');
      const cell = { b, i, ref, el, span: make('span', '', text), open: make('button', 'open', el) };
      cell.open.type = 'button';
      cell.open.onclick = () => openCard(cell);
      if (ref.kind === 'task') {
        cell.tick = make('input', 'tick', el);
        cell.tick.type = 'checkbox';
        cell.tick.onchange = () => tick(ref, cell.tick.checked);
      }
      cells.push(cell);
    }
  }
}

function measure(list) {
  for (const { el } of list) el.classList.remove('cut');
  const cut = list.filter(({ el, span }) => !el.classList.contains('empty') && span.scrollHeight > span.clientHeight + 1);
  for (const { el } of cut) el.classList.add('cut');
  return cut;
}

function draw({ ref, el, span, open, tick: box }) {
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
  if (box) {
    box.checked = done;
    box.setAttribute('aria-label', `Сделано: ${text}`);
  }
}

function hint() {
  const { goal, subs } = plan;
  const left = subs.filter((sub) => !sub.text.trim()).length;
  if (!goal.trim()) return 'Начните с центра: напишите главную цель';
  if (left > 0) return `Через что к ней прийти? Осталось подцелей: ${left}`;
  const empty = subs.flatMap((sub) => sub.tasks).filter((task) => !task.text.trim()).length;
  return empty > 0 ? `Разложите подцели на дела. Свободно клеток: ${empty}` : 'План готов. Отмечайте сделанное';
}

function refresh(ref) {
  // A sub-goal's name is part of its tasks' labels, so the whole branch is redrawn.
  const list = cells.filter((cell) => cell.ref.k === ref.k);
  list.forEach(draw);
  measure(list);
  $('hint').textContent = hint();
}

function refreshAll() {
  cells.forEach(draw);
  measure(cells);
  $('hint').textContent = hint();
  if (card.open) fillCard();
}

function tick(ref, done) {
  setDone(plan, ref, done);
  changed();
  refresh(ref);
}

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
  return { x: from.left - left, y: from.top - top, scaleX: from.width / width, scaleY: from.height / height };
}

function openCard(cell) {
  current = cell;
  cell.el.scrollIntoView({ block: 'nearest' });
  fillCard();
  if (!card.open) card.showModal();
  const { x, y, scaleX, scaleY } = placeCard();
  if (!calm.matches) {
    card.animate(
      [{ transformOrigin: '0 0', transform: `translate(${x}px, ${y}px) scale(${scaleX}, ${scaleY})`, opacity: 0.4 }, { transformOrigin: '0 0', transform: 'none', opacity: 1 }],
      { duration: 200, easing: 'cubic-bezier(.2, .8, .2, 1)' },
    );
  }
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
card.onclose = () => { save(); current.open.focus(); };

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

addEventListener('beforeprint', () => {
  root.classList.add('paper');
  fillDetails(measure(cells));
});
addEventListener('afterprint', () => {
  root.classList.remove('paper');
  measure(cells);
});
$('print').onclick = () => print();

/* ---------- start ---------- */

build();
load();
refreshAll();
new ResizeObserver(() => { if (!root.classList.contains('paper')) measure(cells); }).observe(grid);
