// Pure plan logic: no DOM, no storage.
// Grid address: block b (0..8) and place i inside it (0..8), both row by row, 4 is the middle.

export const MAX_TEXT = 600;
export const MAX_FILE_BYTES = 512 * 1024; // the fullest plan with every character escaped takes about 270 KB
const VERSION = 1;
const SIZE = 8;
const MIDDLE = 4;

const ringIndex = (place) => (place < MIDDLE ? place : place - 1);
const ringPlace = (index) => (index < MIDDLE ? index : index + 1);
const range = (make) => Array.from({ length: SIZE }, (_, n) => make(n));

export function emptyPlan() {
  return { goal: '', subs: range(() => ({ text: '', tasks: range(() => ({ text: '', done: false })) })) };
}

export function cellRef(b, i) {
  if (b === MIDDLE) return i === MIDDLE ? { kind: 'goal' } : { kind: 'sub', k: ringIndex(i) };
  return i === MIDDLE ? { kind: 'sub', k: ringIndex(b) } : { kind: 'task', k: ringIndex(b), t: ringIndex(i) };
}

// Filling order: goal, sub-goals, then the tasks of each sub-goal.
const ORDER = [
  { b: MIDDLE, i: MIDDLE },
  ...range((k) => ({ b: MIDDLE, i: ringPlace(k) })),
  ...range((k) => range((t) => ({ b: ringPlace(k), i: ringPlace(t) }))).flat(),
];

export function step({ b, i }, dir) {
  let at = ORDER.findIndex((pos) => pos.b === b && pos.i === i);
  // The outer copy of a sub-goal is not in the order: it stands right before its first task.
  if (at === -1) at = 1 + SIZE + ringIndex(b) * SIZE - (dir > 0 ? 1 : 0);
  return ORDER[at + dir] ?? null;
}

export function getText(plan, ref) {
  if (ref.kind === 'goal') return plan.goal;
  const sub = plan.subs[ref.k];
  return ref.kind === 'sub' ? sub.text : sub.tasks[ref.t].text;
}

export function setText(plan, ref, value) {
  const text = value.slice(0, MAX_TEXT);
  if (ref.kind === 'goal') plan.goal = text;
  else if (ref.kind === 'sub') plan.subs[ref.k].text = text;
  else {
    const task = plan.subs[ref.k].tasks[ref.t];
    task.text = text;
    if (!text.trim()) task.done = false;
  }
}

export function setDone(plan, { k, t }, done) {
  const task = plan.subs[k].tasks[t];
  task.done = done && task.text.trim() !== '';
}

export function canSwap(a, b) {
  if (a.kind !== b.kind || a.kind === 'goal') return false;
  return a.k !== b.k || a.t !== b.t;
}

// Tasks trade places with their ticks, sub-goals with their whole blocks.
export function swap(plan, a, b) {
  if (!canSwap(a, b)) return false;
  const { subs } = plan;
  if (a.kind === 'sub') [subs[a.k], subs[b.k]] = [subs[b.k], subs[a.k]];
  else {
    const [from, to] = [subs[a.k].tasks, subs[b.k].tasks];
    [from[a.t], to[b.t]] = [to[b.t], from[a.t]];
  }
  return true;
}

// Only filled tasks count. Without k: the whole plan.
export function progress(plan, k) {
  const subs = k === undefined ? plan.subs : [plan.subs[k]];
  const filled = subs.flatMap((sub) => sub.tasks).filter((task) => task.text.trim() !== '');
  return { done: filled.filter((task) => task.done).length, total: filled.length };
}

export function isClosed(plan, k) {
  const { done, total } = progress(plan, k);
  return total > 0 && done === total;
}

// {"v":1,"goal":"...","subs":[["sub-goal",["task", ...8],ticks as a bit mask], ...8]}
export function serialize(plan) {
  const subs = plan.subs.map(({ text, tasks }) => [
    text,
    tasks.map((task) => task.text),
    tasks.reduce((mask, task, t) => mask | (task.done ? 1 << t : 0), 0),
  ]);
  return JSON.stringify({ v: VERSION, goal: plan.goal, subs });
}

export const isEmpty = (plan) => serialize(plan) === serialize(emptyPlan());

function check(ok, what) {
  if (!ok) throw new Error(`Not a plan: ${what}`);
}

const isText = (value) => typeof value === 'string' && value.length <= MAX_TEXT;
const isListOf = (value, length) => Array.isArray(value) && value.length === length;

export function parse(json) {
  check(json.length <= MAX_FILE_BYTES, 'too long');
  const raw = JSON.parse(json);
  check(raw !== null && typeof raw === 'object', 'object expected');
  check(raw.v === VERSION, 'unknown version');
  check(isText(raw.goal), 'goal');
  check(isListOf(raw.subs, SIZE), 'sub-goals');
  const subs = raw.subs.map((sub) => {
    check(isListOf(sub, 3), 'sub-goal');
    const [text, tasks, ticks] = sub;
    check(isText(text), 'sub-goal text');
    check(isListOf(tasks, SIZE) && tasks.every(isText), 'tasks');
    check(Number.isInteger(ticks) && ticks >= 0 && ticks < 1 << SIZE, 'ticks');
    return {
      text,
      tasks: tasks.map((task, t) => ({ text: task, done: task.trim() !== '' && (ticks & (1 << t)) !== 0 })),
    };
  });
  return { goal: raw.goal, subs };
}
