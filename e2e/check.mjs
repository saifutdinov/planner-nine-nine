// Checks what node --test cannot reach: storage, two tabs, files and dragging. Run: node e2e/check.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyPlan, serialize, setDone, setText } from '../site/model.js';
import { launch, sleep } from './browser.mjs';

const KEY = 'planner-nine-nine:v1';
const GOAL = 4 * 9 + 4;
const SAVED = 400; // ms, longer than the page's save delay

const task = (k, t) => ({ kind: 'task', k, t });
function plan(goal = 'Цель') {
  const next = emptyPlan();
  setText(next, { kind: 'goal' }, goal);
  for (const t of [0, 1, 2]) setText(next, task(0, t), `Дело ${t}`);
  setText(next, task(1, 0), 'Соседнее');
  return next;
}

const browser = await launch();
const files = await mkdtemp(join(tmpdir(), 'planner-files-'));
const page = await browser.tab();
await page.open();

const stored = () => page.run((key) => localStorage.getItem(key), KEY);
const goalOnScreen = () => page.run((n) => document.querySelectorAll('.cell')[n].querySelector('.text').textContent, GOAL);
const question = () => page.run(() => (document.getElementById('notice').hidden ? '' : document.querySelector('#notice p').textContent));
const status = () => page.run(() => document.getElementById('status').textContent);
const answer = async (label) => {
  await page.run((text) => [...document.querySelectorAll('#notice button')].find((el) => el.textContent === text).click(), label);
  await sleep(50);
};
const start = async (value) => {
  // Leaving with unsaved changes asks for a confirmation, which a script cannot answer.
  await page.run(() => addEventListener('beforeunload', (event) => event.stopImmediatePropagation(), { capture: true }));
  await page.open('icon.svg'); // the same storage without the page's code
  await page.run((key, text) => {
    localStorage.clear();
    localStorage.setItem(key, text);
  }, KEY, value);
  await page.open();
};
const edit = async (cell, text) => {
  await page.run((n) => document.querySelectorAll('.cell')[n].querySelector('.open').click(), cell);
  await page.type(text);
  await page.run(() => document.getElementById('card').close());
  await sleep(SAVED);
};
// Another page of the same host changes the storage.
const elsewhere = async (code, ...args) => {
  const other = await browser.tab();
  await other.open();
  await other.run(code, ...args);
  await sleep(150);
  await other.call('Page.close');
};
// The browser refuses to store anything more.
const fillStorage = () => page.run(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });

const checks = {
  async 'a cleared storage does not take the plan off the screen'() {
    await start(serialize(plan()));
    await elsewhere(() => localStorage.clear());
    assert.equal(await goalOnScreen(), 'Цель');
    assert.match(await question(), /стёрт/);
    await answer('Сохранить этот');
    assert.equal(await stored(), serialize(plan()));
  },
  async 'garbage from elsewhere does not replace the plan either'() {
    await start(serialize(plan()));
    await elsewhere((key) => localStorage.setItem(key, '{broken'), KEY);
    assert.equal(await goalOnScreen(), 'Цель');
    assert.notEqual(await question(), '');
  },
  async 'a readable plan from a clean tab is taken without questions'() {
    await start(serialize(plan()));
    await elsewhere((key, text) => localStorage.setItem(key, text), KEY, serialize(plan('Новая')));
    assert.equal(await goalOnScreen(), 'Новая');
    assert.equal(await question(), '');
  },
  async 'an unreadable plan is not overwritten until the user agrees'() {
    await start('{broken');
    assert.match(await question(), /не читается/);
    await edit(GOAL, 'Новая цель');
    assert.equal(await stored(), '{broken');
    assert.match(await status(), /Не сохранено/);
    await answer('Начать новый');
    assert.match(await stored(), /Новая цель/);
  },
  async 'an import can be undone even when nothing can be stored'() {
    await start(serialize(plan('Прежняя')));
    await fillStorage();
    await page.chooseFile(join(files, 'plan.json'));
    await answer('Заменить');
    assert.equal(await goalOnScreen(), 'Из файла');
    await answer('Вернуть прежний');
    assert.equal(await goalOnScreen(), 'Прежняя');
  },
  async 'the undo of an import disappears with the first edit'() {
    await start(serialize(plan('Прежняя')));
    await page.chooseFile(join(files, 'plan.json'));
    await answer('Заменить');
    assert.match(await question(), /открыт/);
    await edit(GOAL, '!');
    assert.equal(await question(), '');
  },
  async 'the note about the saved file does not keep the plan text'() {
    await start(serialize(plan()));
    await page.run(() => { HTMLAnchorElement.prototype.click = () => {}; document.getElementById('export').click(); });
    const notes = await page.run((key) => Object.entries(localStorage).filter(([name]) => name !== key).map(([, value]) => value).join(), KEY);
    assert.ok(notes.length > 0 && !notes.includes('Цель'));
    const fresh = await status();
    await edit(GOAL, '!');
    assert.notEqual(await status(), fresh);
  },
  async 'a lost mouse release ends the drag'() {
    await start(serialize(plan()));
    const [from, to] = [await page.middleOf(0), await page.middleOf(1)];
    await page.mouse('mousePressed', from);
    await page.mouse('mouseMoved', to);
    await page.mouse('mouseMoved', to, 0);
    await sleep(SAVED);
    assert.equal(await page.run(() => document.querySelectorAll('.held, .target, .lifted').length), 0);
    assert.equal(await stored(), serialize(plan()));
    await page.mouse('mouseReleased', to, 0);
  },
  async 'a second finger does not join a drag'() {
    await start(serialize(plan()));
    const [one, two, target] = [await page.middleOf(0, '.grip'), await page.middleOf(9, '.grip'), await page.middleOf(1)];
    await page.touch('touchStart', [one]);
    await page.touch('touchMove', [target]);
    await page.touch('touchStart', [target, two]);
    await page.touch('touchMove', [target, [two[0] + 30, two[1] + 30]]);
    assert.equal(await page.run(() => document.querySelectorAll('.held').length), 1);
    assert.equal(await page.run(() => document.querySelectorAll('.cell')[9].style.transform), '');
    await page.touch('touchEnd', []);
    await sleep(SAVED);
    assert.equal(await page.run(() => document.querySelectorAll('.held, .target, .lifted').length), 0);
  },
  async 'a block closed in the card is announced after another tick'() {
    const next = plan();
    for (const t of [0, 1]) setDone(next, task(0, t), true);
    await start(serialize(next));
    const tickInCard = () => page.run(() => document.querySelector('#card-done input').click());
    await page.run(() => document.querySelectorAll('.cell')[2].querySelector('.open').click());
    await tickInCard();
    await page.run(() => { for (let n = 0; n < 6; n++) document.getElementById('card-next').click(); });
    await tickInCard();
    await page.run(() => document.getElementById('card').close());
    await sleep(100);
    assert.equal(await page.run(() => document.querySelectorAll('.block.closed').length), 2);
    assert.match(await page.run(() => document.getElementById('say').textContent), /^Закрыто: .*1, .*2\.$/);
  },
  async 'answering a question returns the focus to the grid'() {
    await start('{broken');
    await answer('Начать новый');
    assert.ok(await page.run(() => document.activeElement.closest('#grid') !== null));
  },
};

await writeFile(join(files, 'plan.json'), serialize(plan('Из файла')));
let failed = 0;
for (const [name, check] of Object.entries(checks)) {
  try {
    await check();
    console.log(`ok     ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAILED ${name}\n       ${error.message.split('\n').slice(0, 4).join(' ')}`);
  }
}
if (browser.errors.length > 0) {
  failed += 1;
  console.log('FAILED page errors:', browser.errors.join('\n'));
}
await browser.close();
await rm(files, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
