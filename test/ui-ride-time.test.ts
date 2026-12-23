// A ride whose time runs out.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { phase, saved, text, TODAY, withToday } from './ui-common.ts';
import type { Driver } from '../tools/drive.ts';
import { type Line, stepAt, at, screen, ready, ride, type, answer, progress } from './ride-common.ts';

/** Notes every heading under the window from here on, the one of the arrival among them. */
async function watchHeadings(app: Driver) {
  await app.js(`(() => {
    window.headings = [];
    new MutationObserver(() => window.headings.push(document.querySelector('#msg h1')?.textContent ?? ''))
      .observe(document.body, { subtree: true, childList: true, characterData: true });
  })()`);
  return () => app.js<string[]>('window.headings');
}

describe('time running out', () => {
  test('with an answer on its way drops it without a word', async (t) => {
    const state = at('japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'recognise'), { change: { days: withToday({ status: 'partial', secondsLeft: 16 }) } });
    const { app, data } = await ride(t, { state, env: { FORCELANGUAGE_SPEED: '4' } });
    await ready(app);
    const before = await progress(data);
    await app.js(`(() => {
      window.shown = [];
      new MutationObserver(() => window.shown.push(document.getElementById('ui').dataset.state + ' ' + document.getElementById('msg').textContent))
        .observe(document.getElementById('ui'), { subtree: true, childList: true, attributes: true, characterData: true });
      // The page is kept busy until main's time is up, so that the answer leaves a ride that has ended.
      const end = Date.now() + 6000;
      while (Date.now() < end);
      document.querySelector('.choice').click();
    })()`);
    await app.wait(phase('arrived'), 15_000);
    assert.equal(await text(app, 'h1'), 'Done for today.');
    assert.deepEqual(await app.js(`window.shown.filter((each) => /^(right|wrong|failed)|get through/.test(each))`), []);
    assert.equal(await app.js(`window.shown.some((each) => each.includes('Time to stop.'))`), true);
    const now = await progress(data);
    assert.deepEqual([now.step, now.cards], [before.step, before.cards]);
  });

  test('with a verdict on show arrives, and the answer stands', async (t) => {
    const place = stepAt('japanese', 'hiragana-a', 'recognise');
    const state = at('japanese', 'hiragana-a', place, { change: { days: withToday({ status: 'partial', secondsLeft: 24 }) } });
    const { app, data } = await ride(t, { state, env: { FORCELANGUAGE_SPEED: '4' } });
    await ready(app);
    const headings = await watchHeadings(app);
    const { item } = await screen(app);
    await answer(app, 'japanese', false);
    await ready(app, 'wrong');
    for (let i = 0; i < 60 && !(await app.js(phase('arrived'))); i++) {
      await app.key('Shift');
      await sleep(300);
    }
    await app.wait(phase('arrived'), 15_000);
    assert.equal(await text(app, 'h1'), 'Done for today.');
    assert.ok((await headings()).includes('Time to stop.'), 'said before arriving');
    assert.equal(await app.js(`document.querySelectorAll('#win *, #sill *').length`), 0);
    const now = await progress(data);
    assert.equal(now.step, place + 1);
    assert.equal(now.cards[item]!.lastCorrect, false);
    assert.deepEqual(app.errors, []);
  });


  const cases: [string, Line, string, number][] = [
    ['an introduction', 'japanese', 'hiragana-ka', 0],
    ['recognise', 'japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'recognise')],
    ['meaning', 'japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'meaning')],
    ['trace', 'japanese', 'hiragana-a', 0],
    ['build', 'japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'build')],
    ['read', 'japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'read')],
    ['order', 'spanish', 'hola', stepAt('spanish', 'hola', 'order')],
  ];
  for (const [what, line, stopId, place] of cases) {
    test(`during ${what} records no answer and arrives`, async (t) => {
      const state = at(line, stopId, place, { fresh: what === 'an introduction', change: { days: withToday({ status: 'partial', secondsLeft: 24 }) } });
      const { app, data } = await ride(t, { state, env: { FORCELANGUAGE_SPEED: '4' } });
      const before = await progress(data, line);
      const s = await screen(app);
      assert.equal(s.type, what === 'an introduction' ? 'trace' : what);
      const headings = await watchHeadings(app);
      const plate = `[document.querySelectorAll('.plate').length, document.querySelectorAll('#win[role], #win[aria-label]').length]`;
      if (what === 'an introduction') assert.deepEqual(await app.js(plate), [1, 1], 'a plate is up');
      // Half an answer, where there is such a thing.
      if (what === 'read') await type(app, 'i');
      if (what === 'build') await app.click('.tk.kana');
      if (what === 'order') await app.click('.tk.coupler');
      for (let i = 0; i < 60 && !(await app.js(phase('arrived'))); i++) {
        await app.key('Shift');
        await sleep(300);
      }
      await app.wait(phase('arrived'), 15_000);
      assert.equal(await text(app, 'h1'), 'Done for today.');
      assert.ok((await headings()).includes('Time to stop.'), 'said before arriving');
      assert.equal(await app.js(`document.querySelectorAll('#win *, #sill *').length`), 0);
      assert.deepEqual(await app.js(plate), [0, 0], 'no plate, and no name for one');
      const now = await progress(data, line);
      assert.deepEqual([now.stop, now.step, now.cards], [before.stop, before.step, before.cards]);
      assert.equal((await saved(data)).days[TODAY]!.status, 'done');
      await sleep(1500);
      assert.deepEqual(app.errors, []);
    });
  }
});
