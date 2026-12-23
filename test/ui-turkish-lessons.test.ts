// The lessons of a ride in Turkish, and the tickets that answer them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tr } from '../src/renderer/text/tr.ts';
import type { StepType } from '../src/shared/types.ts';
import { answer, at, press, ready, screen, step, stepAt, type Line } from './ride-common.ts';
import { all, assertScreen, assertTurkish, broken, courses, inTurkish, resize, turkish } from './turkish-common.ts';
import { phase, SIZES, start, withToday } from './ui-common.ts';

/** The longest words that a meaning can be, in either course and either language. */
const LONGEST = [...new Set(Object.values(courses)
  .flatMap(({ base, texts }) => [base, texts.tr!])
  .flatMap((pack) => Object.values(pack.items))
  .flatMap((item) => item.meaning.split(/[\s\-/]+/)))]
  .sort((a, b) => b.length - a.length)
  .slice(0, 8);

const LESSONS: [StepType, Line, string][] = [
  ['recognise', 'japanese', 'hiragana-a'], ['meaning', 'japanese', 'hiragana-a'], ['trace', 'japanese', 'hiragana-a'],
  ['build', 'japanese', 'hiragana-a'], ['read', 'japanese', 'hiragana-a'], ['order', 'spanish', 'el-la'],
];

/** A right or skipped screen moves on by itself; held, it can be looked at at every size. */
const HOLD = `{ const real = setTimeout; window.setTimeout = (fn, ms, ...rest) => ([1000, 2400, 4500].includes(ms) ? 0 : real(fn, ms, ...rest)); }`;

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
    assert.deepEqual(await broken(app), []);
    await app.js(HOLD);
    if (type === 'trace') {
      await app.js(`document.querySelector('.btn.quiet').click()`);
      await app.wait(`document.getElementById('ui').dataset.state === 'skipped'`);
      assert.deepEqual(await all(app, '#msg p'), [tr.trace.skipped]);
      await assertScreen(app);
      return;
    }
    if (type === 'order') for (const tile of step(line, s).answer!) await press(app, '.tk.coupler', tile);
    else await answer(app, line, true, turkish[line]);
    await ready(app, 'right');
    await assertScreen(app);
  });
}

test('no word on an answer ticket is broken, and the tickets of a question keep one size', async (t) => {
  const state = inTurkish(at('japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'meaning'), { change: { days: withToday({ status: 'partial', secondsLeft: 200 }) } }));
  const { app } = await start(t, { state, reducedMotion: true });
  await app.wait(phase('due'));
  await app.js(`document.querySelector('.go button').click()`);
  await ready(app);
  for (let from = 0; from < LONGEST.length; from += 4) {
    await app.js(`document.querySelectorAll('.choice strong').forEach((el, i) => (el.textContent = ${JSON.stringify(LONGEST)}[${from} + i]))`);
    for (const [width, height] of [...SIZES, [1100, 760] as const]) {
      // Away and back, so that the tickets are fitted to the new words.
      await resize(app, width + 1, height);
      await resize(app, width, height);
      assert.deepEqual(await broken(app), [], `${width}x${height}`);
      const sizes = await app.js<string[]>(`[...document.querySelectorAll('.choice strong')].map((el) => getComputedStyle(el).fontSize)`);
      assert.equal(new Set(sizes).size, 1, sizes.join());
    }
  }
  await assertTurkish(app);
});
