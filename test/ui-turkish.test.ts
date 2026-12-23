// The app in Turkish, and the change of language. Nothing here depends on how a Turkish text is worded:
// the tables are asked for what they say.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readCoursePack } from '../src/engine/pack.ts';
import { markKnown } from '../src/engine/reviews.ts';
import { en } from '../src/renderer/text/en.ts';
import { tr } from '../src/renderer/text/tr.ts';
import type { AppState, StepType } from '../src/shared/types.ts';
import type { Driver } from '../tools/drive.ts';
import { at, answer, press, ready, screen, step, stepAt, type Line } from './ride-common.ts';
import { assertSound, heading, learner, phase, root, saved, SIZES, start, withToday } from './ui-common.ts';

const read = async (line: Line) => (await readCoursePack(join(root, 'packs', line), assert.fail)).texts.tr!;
const turkish = { japanese: await read('japanese'), spanish: await read('spanish') };

const inTurkish = (state: AppState): AppState => ({ ...state, settings: { ...state.settings, ui: 'tr' } });

/** The fixed texts of a table. */
const fixed = (value: unknown): string[] =>
  typeof value === 'string' ? [value.trim()] : typeof value === 'function' ? [] : Object.values(value as object).flatMap(fixed);
const same = new Set(fixed(tr));
/** What would only be on screen if something were still said in English. */
const ENGLISH = fixed(en).filter((each) => !same.has(each));

/** The page is in Turkish as far as its words tell: none of the English table's texts is read or shown. */
async function assertTurkish(app: Driver) {
  assert.equal(await app.js('document.documentElement.lang'), 'tr');
  assert.deepEqual(await app.js(`(() => {
    const english = new Set(${JSON.stringify(ENGLISH)});
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const found = [];
    // The sources and licences stay as written, and are marked as English.
    while (walk.nextNode()) if (!walk.currentNode.parentElement.closest('[lang=en]')) found.push(walk.currentNode.textContent);
    for (const el of document.querySelectorAll('[aria-label], [placeholder]')) found.push(el.getAttribute('aria-label') ?? '', el.getAttribute('placeholder') ?? '');
    return found.map((each) => each.trim()).filter((each) => english.has(each));
  })()`), []);
}

/** Turkish, and sound at every size. */
async function assertScreen(app: Driver) {
  await assertTurkish(app);
  for (const [width, height] of SIZES) {
    await app.protocol('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await app.wait(`innerWidth === ${width}`);
    // The page places what it must at the next frame.
    await app.js('new Promise((done) => requestAnimationFrame(() => setTimeout(done, 700)))');
    await assertSound(app);
  }
}

const all = (app: Driver, selector: string) => app.js<string[]>(`[...document.querySelectorAll(${JSON.stringify(selector)})].map((each) => each.textContent)`);
const checked = `[role=radiogroup] [data-ui][aria-checked=true]`;
const focusedUi = `document.activeElement.dataset.ui`;

test('the welcome changes language at once, keeping the course and the focus', async (t) => {
  const { app, data } = await start(t);
  await heading(app, en.welcome.lineTitle);
  await app.js(`document.querySelectorAll('.course')[1].click()`);
  await app.wait(`document.querySelectorAll('.course')[1].getAttribute('aria-checked') === 'true'`);
  assert.deepEqual(await all(app, '[data-ui]'), ['Türkçe', 'English']);
  assert.deepEqual(await app.js(`[...document.querySelectorAll('[data-ui]')].map((each) => each.lang)`), ['tr', 'en']);
  await app.js(`window.stayed = true; document.querySelector('${checked}').focus()`);
  await app.key('ArrowLeft');
  await heading(app, tr.welcome.lineTitle);
  assert.equal(await app.js(focusedUi), 'tr');
  assert.equal(await app.js('window.stayed'), true);
  assert.equal(await app.js(`document.querySelectorAll('.course')[1].getAttribute('aria-checked')`), 'true');
  assert.deepEqual(await all(app, '.course strong'), [turkish.japanese.manifest.lineName, turkish.spanish.manifest.lineName]);
  assert.equal((await saved(data)).settings.ui, 'tr');
  await assertScreen(app);
  // And back, and forth again.
  await app.key('ArrowRight');
  await heading(app, en.welcome.lineTitle);
  assert.equal(await app.js(focusedUi), 'en');
  await app.key('ArrowRight');
  await heading(app, tr.welcome.lineTitle);
  await app.js(`document.querySelector('.row .btn.main').click()`);
  await heading(app, tr.welcome.lengthTitle);
  await assertTurkish(app);
});

test('Settings changes the sidebar, the page and the meanings without a reload', async (t) => {
  const { app, data } = await start(t, { state: learner({ days: withToday({ status: 'done' }) }) });
  await app.wait(phase('free'));
  await app.js(`window.stayed = true; document.querySelector('[data-page=settings]').click()`);
  await heading(app, en.settings.title);
  assert.equal(await app.js(`document.querySelector('.opt [role=radiogroup]') === document.querySelector('.opt [role=radiogroup], .opt .lever')`), true);
  await app.js(`document.querySelector('${checked}').focus()`);
  await app.key('ArrowLeft');
  await heading(app, tr.settings.title);
  assert.equal(await app.js(focusedUi), 'tr');
  assert.deepEqual(await all(app, '.stops button'), Object.values(tr.shell.pages));
  assert.match((await all(app, '.linebtn'))[0]!, new RegExp(turkish.japanese.manifest.lineName));
  assert.equal(await app.js('window.stayed'), true);
  assert.equal((await saved(data)).settings.ui, 'tr');
  await assertScreen(app);

  await app.js(`document.querySelector('[data-page=today]').click()`);
  await app.wait(`document.querySelector('.due') !== null`);
  const meanings = Object.values(turkish.japanese.items).map((item) => item.meaning);
  const rows = await app.js<string[]>(`[...document.querySelectorAll('.due li > span:first-child')].map((each) => each.lastChild.textContent)`);
  assert.ok(rows.length > 0 && rows.every((each) => meanings.includes(each)), rows.join());
  await assertScreen(app);

  await app.js(`document.querySelector('[data-page=map]').click()`);
  await app.wait(`document.querySelector('.mstop[aria-pressed=true]') !== null`);
  await assertScreen(app);

  await app.js(`document.querySelector('[data-page=words]').click()`);
  await app.wait(`document.querySelector('.words') !== null`);
  await assertScreen(app);
});

test('the Words search takes I, ı, İ and i for one letter', async (t) => {
  const card = markKnown(new Date('2027-01-05T09:00:00'));
  const state = inTurkish(learner({ days: withToday({ status: 'done' }), lines: { japanese: { cards: { 'えき': card, 'あお': card }, stop: 1, step: 0, rides: 8, placed: false } } }));
  assert.equal(turkish.japanese.items['えき']!.meaning, 'istasyon');
  const { app } = await start(t, { state });
  await app.wait(phase('free'));
  await app.js(`document.querySelector('[data-page=words]').click()`);
  await app.wait(`document.querySelector('#q') !== null`);
  for (const asked of ['ISTASYON', 'istasyon', 'ıstasyon', 'İSTASYON']) {
    await app.js(`(() => { const q = document.getElementById('q'); q.value = ''; q.focus(); })()`);
    await app.type(asked);
    assert.deepEqual(await all(app, '.word b'), ['えき'], asked);
  }
});

const LESSONS: [StepType, Line, string][] = [
  ['recognise', 'japanese', 'hiragana-a'], ['meaning', 'japanese', 'hiragana-a'], ['trace', 'japanese', 'hiragana-a'],
  ['build', 'japanese', 'hiragana-a'], ['read', 'japanese', 'hiragana-a'], ['order', 'spanish', 'el-la'],
];

for (const [type, line, stop] of LESSONS) {
  test(`a ${type} lesson is in Turkish`, async (t) => {
    const state = inTurkish(at(line, stop, stepAt(line, stop, type), { change: { days: withToday({ status: 'partial', secondsLeft: 200 }) } }));
    const { app } = await start(t, { state, reducedMotion: true });
    await app.wait(phase('due'));
    await app.js(`document.querySelector('.go button').click()`);
    await ready(app);
    const s = await screen(app);
    assert.equal(s.type, type);
    assert.deepEqual(await all(app, '.step:not(:last-of-type)[aria-current]'), [tr.lesson.groups[type]]);
    await assertScreen(app);
    if (type === 'trace') {
      await app.js(`document.querySelector('.btn.quiet').click()`);
      return;
    }
    if (type === 'meaning') {
      const right = turkish[line].items[s.item]!.meaning;
      const options = await all(app, '.choice strong');
      assert.ok(options.includes(right), options.join());
      await app.js(`document.querySelectorAll('.choice')[${options.indexOf(right)}].click()`);
    } else if (type === 'order') {
      for (const tile of step(line, s).answer!) await press(app, '.tk.coupler', tile);
    } else await answer(app, line);
    await ready(app, 'right');
    await assertTurkish(app);
    await assertSound(app);
  });
}
