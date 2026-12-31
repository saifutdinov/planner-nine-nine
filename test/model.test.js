import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_TEXT, MAX_FILE_BYTES, emptyPlan, isEmpty, cellRef, step, getText, setText, setDone,
  canSwap, swap, progress, isClosed, serialize, parse,
} from '../site/model.js';

const goal = { kind: 'goal' };
const sub = (k) => ({ kind: 'sub', k });
const task = (k, t) => ({ kind: 'task', k, t });

function filledPlan() {
  const plan = emptyPlan();
  setText(plan, goal, 'Главная "цель" <b>');
  setText(plan, sub(7), 'Подцель\nв две строки');
  setText(plan, task(0, 0), 'Первое дело');
  setText(plan, task(7, 7), 'Последнее дело');
  setDone(plan, task(7, 7), true);
  return plan;
}

test('grid addresses one goal, 8 sub-goals twice and 64 tasks once', () => {
  const seen = {};
  for (let b = 0; b < 9; b++) {
    for (let i = 0; i < 9; i++) {
      const key = JSON.stringify(cellRef(b, i));
      seen[key] = (seen[key] ?? 0) + 1;
    }
  }
  const counts = (kind) => Object.entries(seen).filter(([key]) => JSON.parse(key).kind === kind).map(([, n]) => n);
  assert.deepEqual(counts('goal'), [1]);
  assert.deepEqual(counts('sub'), Array(8).fill(2));
  assert.deepEqual(counts('task'), Array(64).fill(1));
});

test('a sub-goal stands in the ring on the side of its own block', () => {
  for (const b of [0, 1, 2, 3, 5, 6, 7, 8]) assert.deepEqual(cellRef(4, b), cellRef(b, 4));
});

test('step walks goal, sub-goals, then tasks block by block, and stops at the ends', () => {
  const visited = [];
  for (let pos = { b: 4, i: 4 }; pos; pos = step(pos, 1)) visited.push(cellRef(pos.b, pos.i));
  assert.equal(visited.length, 73);
  assert.deepEqual(visited.slice(0, 2), [goal, sub(0)]);
  assert.deepEqual(visited.slice(8, 11), [sub(7), task(0, 0), task(0, 1)]);
  assert.deepEqual(visited.at(-1), task(7, 7));
  assert.equal(step({ b: 4, i: 4 }, -1), null);
});

test('step from the outer copy of a sub-goal goes to its own first task', () => {
  const pos = step({ b: 8, i: 4 }, 1);
  assert.deepEqual(cellRef(pos.b, pos.i), task(7, 0));
});

test('an empty task cannot be done, clearing the text clears the tick', () => {
  const plan = emptyPlan();
  setDone(plan, task(1, 1), true);
  assert.equal(plan.subs[1].tasks[1].done, false);
  setText(plan, task(1, 1), 'Дело');
  setDone(plan, task(1, 1), true);
  assert.equal(plan.subs[1].tasks[1].done, true);
  setText(plan, task(1, 1), '  ');
  assert.equal(plan.subs[1].tasks[1].done, false);
});

test('text is cut to the limit', () => {
  const plan = emptyPlan();
  setText(plan, goal, 'я'.repeat(MAX_TEXT + 5));
  assert.equal(getText(plan, goal).length, MAX_TEXT);
});

test('serialize and parse give the same plan back', () => {
  const plan = filledPlan();
  assert.deepEqual(parse(serialize(plan)), plan);
  assert.deepEqual(parse(serialize(emptyPlan())), emptyPlan());
});

test('parse rejects everything that is not a plan', () => {
  const broken = (change) => {
    const raw = JSON.parse(serialize(filledPlan()));
    change(raw);
    return JSON.stringify(raw);
  };
  const cases = {
    'not json': '{',
    'over the file cap': `${' '.repeat(MAX_FILE_BYTES)}${serialize(filledPlan())}`,
    null: 'null',
    array: '[]',
    'newer version': broken((r) => { r.v = 2; }),
    'goal is not text': broken((r) => { r.goal = { toString: 1 }; }),
    'text over the limit': broken((r) => { r.goal = 'x'.repeat(MAX_TEXT + 1); }),
    'seven sub-goals': broken((r) => { r.subs.pop(); }),
    'sub-goal is not a list': broken((r) => { r.subs[0] = null; }),
    'nine tasks': broken((r) => { r.subs[0][1].push(''); }),
    'task is not text': broken((r) => { r.subs[0][1][0] = 5; }),
    'ticks out of range': broken((r) => { r.subs[0][2] = 256; }),
    'ticks not integer': broken((r) => { r.subs[0][2] = 1.5; }),
  };
  for (const [name, text] of Object.entries(cases)) assert.throws(() => parse(text), Error, name);
});

test('parse drops a tick on an empty task and unknown fields', () => {
  const raw = JSON.parse(serialize(emptyPlan()));
  raw.subs[0][2] = 255;
  raw.extra = 'x';
  assert.deepEqual(parse(JSON.stringify(raw)), emptyPlan());
});

test('the text limit is 600 and the fullest plan fits into the file cap', () => {
  assert.equal(MAX_TEXT, 600);
  const plan = emptyPlan();
  const worst = '\u0001'.repeat(MAX_TEXT); // six bytes each in JSON
  for (let b = 0; b < 9; b++) for (let i = 0; i < 9; i++) setText(plan, cellRef(b, i), worst);
  assert.ok(new TextEncoder().encode(serialize(plan)).length <= MAX_FILE_BYTES);
});

test('isEmpty tells an untouched plan', () => {
  assert.equal(isEmpty(emptyPlan()), true);
  assert.equal(isEmpty(filledPlan()), false);
});

test('tasks swap with their ticks, also across blocks', () => {
  const plan = filledPlan();
  assert.equal(swap(plan, task(0, 0), task(7, 7)), true);
  assert.deepEqual(plan.subs[0].tasks[0], { text: 'Последнее дело', done: true });
  assert.deepEqual(plan.subs[7].tasks[7], { text: 'Первое дело', done: false });
});

test('a sub-goal swaps together with its whole block', () => {
  const plan = filledPlan();
  const [first, last] = [structuredClone(plan.subs[0]), structuredClone(plan.subs[7])];
  assert.equal(swap(plan, sub(0), sub(7)), true);
  assert.deepEqual(plan.subs[0], last);
  assert.deepEqual(plan.subs[7], first);
});

test('every other swap is refused and changes nothing', () => {
  const pairs = [[goal, sub(0)], [sub(0), goal], [goal, goal], [task(0, 0), sub(0)], [sub(1), task(0, 0)], [sub(2), sub(2)], [task(3, 4), task(3, 4)]];
  for (const [a, b] of pairs) {
    const plan = filledPlan();
    assert.equal(canSwap(a, b), false);
    assert.equal(swap(plan, a, b), false);
    assert.deepEqual(plan, filledPlan());
  }
});

test('progress counts filled tasks only', () => {
  const plan = emptyPlan();
  assert.deepEqual(progress(plan), { done: 0, total: 0 });
  assert.equal(isClosed(plan, 2), false, 'an empty block is not closed');
  setText(plan, task(2, 0), 'a');
  setText(plan, task(2, 1), 'b');
  setText(plan, task(3, 0), 'c');
  setDone(plan, task(2, 0), true);
  assert.deepEqual(progress(plan, 2), { done: 1, total: 2 });
  assert.deepEqual(progress(plan), { done: 1, total: 3 });
  assert.equal(isClosed(plan, 2), false);
  setDone(plan, task(2, 1), true);
  assert.equal(isClosed(plan, 2), true);
});
