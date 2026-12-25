// The app in Turkish outside a ride, and the change of language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { markKnown } from '../src/engine/reviews.ts';
import { en } from '../src/renderer/text/en.ts';
import { tr } from '../src/renderer/text/tr.ts';
import { all, assertScreen, assertTurkish, broken, inTurkish, resize, turkish } from './turkish-common.ts';
import { heading, learner, phase, saved, start, withToday } from './ui-common.ts';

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
  assert.deepEqual(await all(app, '.course strong'), [turkish.japanese.manifest.lineName, turkish.spanish.manifest.lineName, turkish.english.manifest.lineName]);
  assert.equal((await saved(data)).settings.ui, 'tr');
  await assertScreen(app);
  // And back, and forth again.
  await app.key('ArrowRight');
  await heading(app, en.welcome.lineTitle);
  assert.equal(await app.js(focusedUi), 'en');
  await app.key('ArrowRight');
  await heading(app, tr.welcome.lineTitle);
});

test('every step of the welcome is in Turkish', async (t) => {
  const { app } = await start(t);
  await heading(app, en.welcome.lineTitle);
  await app.js(`document.querySelector('[data-ui=tr]').click()`);
  await heading(app, tr.welcome.lineTitle);
  const press = async (selector: string, title?: string) => {
    await app.js(`document.querySelector('${selector}').click()`);
    if (title) await heading(app, title);
  };
  await press('.row .btn.main', tr.welcome.lengthTitle);
  await assertScreen(app);
  await press('.row .btn.main', tr.welcome.checkTitle);
  await assertScreen(app);
  await press('.row .btn.main');
  await app.wait(`document.querySelector('.tickets .choice') !== null`);
  await assertScreen(app);
  assert.deepEqual(await broken(app), []);
  // One answer, and then whatever the check asks is not known.
  await press('.tickets .choice');
  for (let asked = 0; (await all(app, 'h1'))[0] !== tr.welcome.placeTitle; asked++) {
    assert.ok(asked < 10, 'the check comes to an end');
    await app.wait(`document.querySelector('.row button:not([aria-disabled])') !== null`);
    if ((await all(app, '.tickets .choice')).length > 0) await press('.row button:not([aria-disabled])');
  }
  await assertScreen(app);
  await press('.row .btn.main', tr.welcome.rulesTitle);
  await assertScreen(app);
  await press('.row .btn.main', tr.welcome.startTitle);
  await assertScreen(app);
});

test('the buttons of the longer steps of the welcome are on screen', async (t) => {
  const { app } = await start(t);
  /** How far the page runs on below the window, and the buttons that are not wholly in it. */
  const below = () => app.js<{ scroll: number; out: string[] }>(`(() => {
    const page = document.querySelector('.page');
    const out = [...page.querySelectorAll('.row button')].filter((el) => el.getBoundingClientRect().bottom > innerHeight).map((el) => el.textContent);
    return { scroll: page.scrollHeight - page.clientHeight, out };
  })()`);
  const on = async (title: string) => {
    await app.js(`document.querySelector('.row .btn.main').click()`);
    await heading(app, title);
    await sleep(700);
  };
  for (const words of [en, tr]) {
    await resize(app, 1440, 860);
    await app.js(`document.querySelector('[data-ui=${words === tr ? 'tr' : 'en'}]').click()`);
    await heading(app, words.welcome.lineTitle);
    await on(words.welcome.lengthTitle);
    await resize(app, 760, 760);
    assert.equal((await below()).scroll, 0, `the length step, ${words.welcome.lengthTitle}`);
    await on(words.welcome.checkTitle);
    await app.js(`document.querySelectorAll('.row button')[1].click()`);
    await heading(app, words.welcome.rulesTitle);
    await sleep(700);
    for (const [width, height] of [[1100, 760], [1440, 860]] as const) {
      await resize(app, width, height);
      assert.deepEqual((await below()).out, [], `the rules step at ${width}x${height}, ${words.welcome.rulesTitle}`);
    }
    // Where there is room for it, the picture stays.
    await resize(app, 1920, 1080);
    assert.ok(await app.js<number>(`document.querySelector('.hero').offsetHeight`) >= 180);
    // Back to the first step, for the next language. On the check's step, Back comes last.
    for (const [selector, title] of [
      ['.row button', words.welcome.checkTitle],
      ['.row button:last-child', words.welcome.lengthTitle],
      ['.row button', words.welcome.lineTitle],
    ]) {
      await app.js(`document.querySelector('${selector}').click()`);
      await heading(app, title!);
    }
  }
});

test('the focus ring of a switch stands clear of its label', async (t) => {
  const { app } = await start(t, { state: learner({ days: withToday({ status: 'done' }) }) });
  await app.wait(phase('free'));
  await app.js(`document.querySelector('[data-page=settings]').click()`);
  await app.wait(`document.querySelector('.sw') !== null`);
  await sleep(700);
  /** The room between the switch's parts and the edge of the box that the ring is drawn around. */
  const room = await app.js<number[]>(`(() => {
    const sw = document.querySelector('.sw');
    const box = sw.getBoundingClientRect();
    const train = sw.querySelector('.tr').getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(sw.querySelector('.tx'));
    const word = range.getBoundingClientRect();
    return [word.top - box.top, box.right - word.right, box.bottom - word.bottom, train.left - box.left];
  })()`);
  assert.ok(room.every((each) => each >= 4), room.join());
});

test('a step gone on to before the new language arrives is drawn again in it, the focus kept', async (t) => {
  const { app } = await start(t);
  await heading(app, en.welcome.lineTitle);
  // Both in one go, so that the step changes before main can have answered.
  await app.js(`document.querySelector('[data-ui=tr]').click(); document.querySelector('.row .btn.main').click()`);
  await heading(app, tr.welcome.lengthTitle);
  assert.equal(await app.js(`document.activeElement.getAttribute('role')`), 'slider');
  assert.deepEqual(await all(app, '.row button'), [tr.common.back, tr.common.continue]);
  await assertTurkish(app);
});

test('Settings changes the sidebar, the page and the meanings without a reload', async (t) => {
  const { app, data } = await start(t, { state: learner({ days: withToday({ status: 'done' }) }) });
  await app.wait(phase('free'));
  await app.js(`window.stayed = true; document.querySelector('[data-page=settings]').click()`);
  await heading(app, en.settings.title);
  assert.equal(await app.js(`document.querySelector('.opt [role=radiogroup]') === document.querySelector('.opt [role=radiogroup], .opt .lever')`), true);
  await app.js(`document.querySelector('${checked}').focus();
    window.drawn = 0;
    new MutationObserver((changes) => (window.drawn += changes.filter((each) => [...each.addedNodes].some((node) => node.className === 'options' || node.querySelector?.('.options'))).length))
      .observe(document.querySelector('.page'), { childList: true })`);
  await app.key('ArrowLeft');
  await heading(app, tr.settings.title);
  await sleep(500);
  assert.equal(await app.js('window.drawn'), 1);
  // What was said before the change is left behind.
  await app.js(`document.getElementById('say').textContent = ''`);
  assert.equal(await app.js(focusedUi), 'tr');
  assert.deepEqual(await all(app, '.stops button'), Object.values(tr.shell.pages));
  assert.match((await all(app, '.linebtn'))[0]!, new RegExp(turkish.japanese.manifest.lineName));
  assert.equal(await app.js('window.stayed'), true);
  assert.equal((await saved(data)).settings.ui, 'tr');
  await assertScreen(app);

  await app.js(`document.querySelector('[data-page=today]').click()`);
  await app.wait(`document.querySelector('.notice') !== null`);
  await assertScreen(app);

  await app.js(`document.querySelector('[data-page=map]').click()`);
  await app.wait(`document.querySelector('.mstop[aria-pressed=true]') !== null`);
  await assertScreen(app);

  await app.js(`document.querySelector('[data-page=words]').click()`);
  await app.wait(`document.querySelector('.words') !== null`);
  const meanings = Object.values(turkish.japanese.items).map((item) => item.meaning);
  const rows = await all(app, '.words [role=row] > :nth-child(3)');
  assert.ok(rows.filter((each) => meanings.includes(each)).length > 0, rows.join());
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

test('a ride that is due, and the question before it is skipped, are in Turkish', async (t) => {
  const { app } = await start(t, { state: inTurkish(learner()) });
  await app.wait(phase('due'));
  await assertScreen(app);
  await app.js(`document.querySelectorAll('.board .btn')[1].click()`);
  await app.wait(`document.querySelector('.ask') !== null`);
  assert.deepEqual(await all(app, '.ask h1'), [tr.today.skipQuestion]);
  await assertScreen(app);
  // The question and its buttons stand whole on the window, however small that is.
  for (const [width, height] of [[760, 760], [1100, 760], [1440, 860]] as const) {
    await resize(app, width, height);
    await sleep(700);
    assert.deepEqual(await app.js(`(() => {
      const hero = document.querySelector('.hero').getBoundingClientRect();
      return [...document.querySelectorAll('.notice, .board .btn')].filter((each) => {
        const box = each.getBoundingClientRect();
        return box.top < hero.top + 8 || box.bottom > hero.bottom - 8 || box.left < hero.left + 8 || box.right > hero.right - 8;
      }).map((each) => each.textContent);
    })()`), [], `${width}x${height}`);
  }
});
