// Today, the welcome and the shell around them, in the real app started by tools/drive.ts.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { AppState } from '../src/shared/types.ts';
import { allStops } from '../src/engine/pack.ts';
import { packs, ready } from './ride-common.ts';
import { startApp, within, type Driver } from '../tools/drive.ts';
import { assertSound, choose, focused, heading, labels, learner, logged, log, phase, saved, SIZES, start, tabTo, text, TODAY, withToday } from './ui-common.ts';

/** Today's three states must be read at a glance, without scrolling. */
const assertFits = async (app: Driver) => {
  const [content, room] = await app.js<[number, number]>(`[document.querySelector('.page').scrollHeight, document.querySelector('.page').clientHeight]`);
  assert.ok(content <= room, `${content} in ${room}`);
};
/** Breaks the page, so that the next screen cannot be drawn, then asks for one. */
const breakThenRide = (app: Driver) => app.js(`document.querySelector('.side').remove(); document.querySelector('.go button').click()`);

describe('the welcome', () => {
  test('goes to Today by keyboard alone', async (t) => {
    const { app, data } = await start(t);
    await app.wait(phase('welcome'));
    await heading(app, 'Choose Your Line');
    assert.notEqual(await focused(app), 'BODY');
    // Each line's ticket is its own paper, and promises only what is built.
    assert.deepEqual(await app.js(`[...document.querySelectorAll('.course small')].map((each) => each.textContent)`), ['48 stops ready', '22 stops ready']);
    assert.match(await app.js<string>(`getComputedStyle(document.querySelectorAll('.course')[1]).backgroundImage + getComputedStyle(document.querySelectorAll('.course')[1]).backgroundColor`), /rgb\(228, 238, 245\)/);
    // The arrows move between the lines.
    await app.key('ArrowDown');
    await app.wait(`document.querySelector('.course[aria-checked=true]').textContent.includes('Spanish Line')`);
    await app.key('ArrowUp');
    await app.wait(`document.querySelector('.course[aria-checked=true]').textContent.includes('Japanese Line')`);
    await choose(app, /^Continue$/);

    await heading(app, 'How Long Is a Ride?');
    await sleep(900);
    const [lever, back, below] = await app.js<number[]>(`(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      return [box('.lever').left, box('.row .btn').left, innerHeight - box('.row').bottom];
    })()`);
    assert.ok(Math.abs(lever! - back!) <= 4, `lever ${lever}, button ${back}`);
    assert.ok(below! >= 0 && below! < 60, `the landscape takes the spare height, ${below} left`);
    await tabTo(app, /^5678910$/);
    await app.key('ArrowRight');
    await app.wait(`document.querySelector('[role=slider]').getAttribute('aria-valuenow') === '8'`);
    await choose(app, /^Continue$/);

    await heading(app, 'Do you know some already?');
    await choose(app, /^Start From the Beginning$/);

    await heading(app, 'Skips and Emergencies');
    assert.match(await text(app, '.page'), /This is a commitment tool, not security\. Ctrl\+Alt\+Del always works\./);
    assert.match(await text(app, '.rules'), /Ending the app from Task Manager frees your PC\. If you then restart the PC, it can lock again that day\./);
    assert.ok(await app.js(`(() => { const card = document.querySelector('.rules'); return card.scrollHeight <= card.clientHeight + 1; })()`), 'the rules are all on their card');
    await choose(app, /^Continue$/);

    await heading(app, 'Before You Go');
    assert.equal(await app.js(`document.querySelector('[role=switch]').getAttribute('aria-checked')`), 'false');
    await tabTo(app, /^Finish$/);
    // Seen right after the click, while main has yet to answer.
    await app.js(`addEventListener('click', () => queueMicrotask(() => {
      const b = document.activeElement;
      window.pressed = [b.textContent, b.disabled, b.getAttribute('aria-disabled')];
    }))`);
    await app.key('Enter');

    await app.wait(phase('free'));
    assert.deepEqual(await app.js(`window.pressed`), ['Finish', false, 'true'], 'Finish keeps focus while it works');
    await app.wait(`/^Next stop:/.test(document.querySelector('h1').textContent)`);
    await sleep(400);
    assert.notEqual(await focused(app), 'BODY');
    const state = await saved(data);
    assert.deepEqual([state.firstRunDone, state.line, state.settings.minutes, state.settings.startWithWindows], [true, 'japanese', 8, false]);
    assert.deepEqual(app.errors, []);
  });

  test('a welcome that cannot be saved says so, keeps the choices and the check, and can be finished again', async (t) => {
    const { app, data } = await start(t);
    await heading(app, 'Choose Your Line');
    await choose(app, /^Continue$/);
    await heading(app, 'How Long Is a Ride?');
    await tabTo(app, /^5678910$/);
    await app.key('ArrowRight');
    await choose(app, /^Continue$/);
    await choose(app, /^Check What I Know$/);
    await app.wait(`document.querySelectorAll('.choice').length >= 2`);
    for (let tries = 0; tries < 30 && !(await app.js(`/Your Place/.test(document.querySelector('h1')?.textContent)`)); tries++) {
      await app.js(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'I Don’t Know This')?.click()`);
      await sleep(200);
    }
    await choose(app, /^Continue$/);
    await choose(app, /^Continue$/);
    await heading(app, 'Before You Go');
    // A folder where the new state is written first makes every save fail.
    await mkdir(join(data, 'state.tmp.json'));
    await choose(app, /^Finish$/);
    await app.wait(`/couldn’t be saved/.test(document.querySelector('.trouble').textContent)`, 10_000);
    assert.equal(await app.js(phase('welcome')), true);
    await rm(join(data, 'state.tmp.json'), { recursive: true });
    await choose(app, /^Finish$/);
    await app.wait(phase('free'));
    const state = await saved(data);
    assert.deepEqual([state.firstRunDone, state.settings.minutes, state.lines.japanese!.placed], [true, 8, true]);
  });

  test('checks what is known with a station sign and four tickets', async (t) => {
    const { app, data } = await start(t);
    await heading(app, 'Choose Your Line');
    await choose(app, /^Continue$/);
    await heading(app, 'How Long Is a Ride?');
    await choose(app, /^Continue$/);
    await app.js(`window.live = document.getElementById('say')`);
    await choose(app, /^Check What I Know$/);
    await app.wait(`document.querySelectorAll('.choice').length >= 2`);
    // A screen reader is told the question, and what the sign says, but not the answer.
    assert.equal(await app.js(`document.querySelector('.hero canvas').getAttribute('aria-label')`), 'A station sign reading あ');
    await app.wait(`window.live.isConnected && /Which station is this\?/.test(window.live.textContent)`);
    assert.equal(await app.js(`document.querySelectorAll('.page [role=status]').length`), 0);
    assert.equal(await app.js(`document.querySelectorAll('.choice').length`), 4);
    assert.notEqual(await focused(app), 'BODY');
    await assertSound(app);
    // A number key takes a ticket; "I Don't Know This" counts as a miss, and a miss ends the check.
    await app.key('1');
    for (let tries = 0; tries < 30 && !(await app.js(`/Your Place/.test(document.querySelector('h1')?.textContent)`)); tries++) {
      await app.js(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'I Don’t Know This')?.click()`);
      await sleep(200);
    }
    await heading(app, 'Your Place Is Marked');
    await choose(app, /^Continue$/);
    await choose(app, /^Continue$/);
    await choose(app, /^Finish$/);
    await app.wait(phase('free'));
    assert.equal((await saved(data)).lines.japanese!.placed, true);
    assert.deepEqual(app.errors, []);
  });
});

describe('Today', () => {
  test('when a ride is due it shows the next stop, the week and the skips, and closes nothing off', async (t) => {
    const { app, data } = await start(t, { state: learner() });
    await app.wait(phase('due'));
    await heading(app, 'Next stop: か き く け こ');
    await logged(data, / locked\n/);
    assert.equal(await text(app, '.notice p'), 'Your PC opens after a seven-minute ride.');
    assert.equal(await focused(app), 'Depart');
    // One sign and what to do about it, and under the window only the line.
    assert.deepEqual(await app.js(`[...document.querySelectorAll('.page button')].map((each) => each.textContent)`), ['Depart', 'Skip Today']);
    assert.deepEqual(await app.js(`[...document.querySelector('.page').children].map((each) => each.className)`), ['hero whole', 'stopline']);
    assert.equal(await app.js(`document.querySelectorAll('.line li').length`), 18);
    assert.equal(await text(app, '.line li.here b'), 'か');
    assert.equal(await app.js(`document.querySelector('.line li.here b').lang`), 'ja');
    assert.match(await text(app, '.side'), /Emergency\? Ctrl\+Alt\+Del always works, even mid-ride\./);
    assert.doesNotMatch(await text(app, '.page'), /fluent speaker/);

    // Settings is there but shut, there is no Close, and the line cannot be changed.
    const shown = await labels(app);
    assert.ok(!shown.includes('Close'), shown.join());
    assert.ok(!shown.includes('Ride Again'), shown.join());
    assert.equal(await app.js(`document.querySelector('[data-page=settings]').getAttribute('aria-disabled')`), 'true');
    assert.equal(await app.js(`document.querySelector('.linebtn').getAttribute('aria-disabled')`), 'true');
    await app.click('[data-page=settings]');
    await app.click('.linebtn');
    assert.equal(await app.js(`document.querySelector('.menu')`), null);
    await heading(app, 'Next stop: か き く け こ');

    // The other pages can be read, and focus goes with the page.
    await app.click('[data-page=map]');
    // The map is headed by the line's own name.
    await heading(app, 'Japanese Line');
    assert.equal(await focused(app), 'Line Map');
    // The week and the skips are here.
    assert.equal(await app.js(`document.querySelectorAll('.week > span').length`), 7);
    assert.equal(await app.js(`document.querySelectorAll('.week .did').length`), 2);
    assert.match(await text(app, '.pass'), /Commuter pass, Japanese Line/);
    assert.match(await text(app, '.skips'), /2 skips left/);
    assert.match(await text(app, '.page'), /This course hasn’t been checked by a fluent speaker yet\./);
    await app.click('[data-page=words]');
    await heading(app, 'Words');
    await app.click('[data-page=today]');
    await heading(app, 'Next stop: か き く け こ');
    await sleep(600);
    await assertSound(app);
  });

  test('a skip is asked about first, can be taken back, and uses one of the two', async (t) => {
    const { app, data } = await start(t, { state: learner() });
    await app.wait(phase('due'));
    await choose(app, /^Skip Today$/);
    await app.wait(`document.querySelector('.ask') !== null`);
    assert.match(await text(app, '.ask'), /Skip today’s ride\?.*You’ll have 1 skip left until Monday\./);
    assert.equal(await focused(app), 'Keep My Ride');
    await app.key('Enter');
    await app.wait(`document.querySelector('.ask') === null`);
    assert.equal(await focused(app), 'Skip Today');
    assert.equal((await saved(data)).skipDays.length, 0);

    // Escape takes it back too.
    await app.key('Enter');
    await app.wait(`document.querySelector('.ask') !== null`);
    await app.key('Escape');
    await app.wait(`document.querySelector('.ask') === null`);

    await app.key('Enter');
    await app.wait(`document.querySelector('.ask') !== null`);
    await assertSound(app);
    await choose(app, /^Skip Today$/);
    assert.notEqual(await focused(app), 'BODY');
    await sleep(300);
    assert.equal(await app.js(`document.querySelectorAll('.holes i.gone').length`), 1, 'the hole is punched');
    assert.doesNotMatch(await log(data), /PC opened/, 'and seen before the screen goes');
    assert.notEqual(await focused(app), 'BODY');
    await app.wait(phase('free'), 8000);
    await logged(data, /PC opened/);
    assert.deepEqual((await saved(data)).skipDays, [TODAY]);
    await app.wait(`/You skipped today/.test(document.querySelector('.notice p')?.textContent)`);
    const shown = await labels(app);
    assert.ok(shown.includes('Close') && shown.includes('Depart') && !shown.includes('Skip Today'), shown.join());
    assert.notEqual(await focused(app), 'BODY');
    await app.click('[data-page=map]');
    await app.wait(`/1 skip left/.test(document.querySelector('.skips')?.textContent)`);
    assert.equal(await app.js(`document.querySelectorAll('.holes i.gone').length`), 1);
    assert.equal(await app.js(`document.querySelectorAll('.week .skipped').length`), 1);
    assert.deepEqual(app.errors, []);
  });

  test('after a skip the screen is redrawn from main as it now is, not as it was', async (t) => {
    const { app } = await start(t, { state: learner() });
    await app.wait(phase('due'));
    await choose(app, /^Skip Today$/);
    await app.wait(`document.querySelector('.ask') !== null`);
    await choose(app, /^Skip Today$/);
    await app.wait(`document.querySelector('.holes i.gone') !== null`);
    // Changed before the redraw that follows the skip.
    await app.js(`app.setSettings({ sounds: false }).then(() => true)`);
    await app.wait(phase('free'), 8000);
    await choose(app, /^Depart$/);
    await app.wait(phase('riding'));
    await app.wait(`document.querySelector('.icon[aria-pressed]') !== null`);
    assert.equal(await app.js(`document.querySelector('.icon[aria-pressed]').getAttribute('aria-pressed')`), 'true', 'still muted');
  });

  test('a free day counts the rides without saying how many there will be', async (t) => {
    const { app } = await start(t, { state: learner({ days: withToday({ status: 'left-early' }) }) });
    await app.wait(phase('free'));
    assert.equal(await text(app, '.notice p'), 'Ride 9. You last stopped at あ.');
  });

  test('with nothing due the line can be changed, Settings opens and the app can be closed', async (t) => {
    const { app, data } = await start(t, { state: learner({ days: withToday({ status: 'done' }) }) });
    await app.wait(phase('free'));
    const shown = await labels(app);
    assert.ok(shown.includes('Ride Again') && shown.includes('Close'), shown.join());
    assert.equal(await app.js(`document.querySelector('[data-page=settings]').getAttribute('aria-disabled')`), null);
    await assertSound(app);
    await app.click('[data-page=settings]');
    await heading(app, 'Settings');
    await app.click('[data-page=today]');

    await tabTo(app, /Japanese Line$/);
    await app.key('Enter');
    await app.wait(`document.querySelector('.menu') !== null`);
    await app.key('Escape');
    await app.wait(`document.querySelector('.menu') === null`);
    assert.match(await focused(app), /Japanese Line$/);
    await app.key('Enter');
    await app.key('ArrowDown');
    await app.key('Enter');
    await app.wait(`document.documentElement.dataset.scenery === 'olives'`);
    await app.wait(`/Spanish Line/.test(document.querySelector('.linebtn')?.textContent)`);
    assert.equal((await saved(data)).line, 'spanish');
    assert.equal(await app.js(`getComputedStyle(document.documentElement).getPropertyValue('--line').trim()`), '#ff8a5c');
    assert.notEqual(await focused(app), 'BODY');
    await sleep(600);
    await assertSound(app);

    // Main minimises the app, which this off-screen window does not show; the app stays.
    await choose(app, /^Close$/);
    await logged(data, /PC opened/);
    assert.equal(await app.js(phase('free')), true);
  });

  test('choosing another line after a ride shows that line’s Today', async (t) => {
    const { app } = await start(t, { state: learner({ days: withToday({ status: 'done' }) }) });
    await app.wait(phase('free'));
    await choose(app, /^Ride Again$/);
    await app.wait(`[...document.querySelectorAll('.leave')].some((each) => each.textContent === 'End Ride')`);
    await choose(app, /^End Ride$/);
    await app.wait(phase('arrived'), 10_000);
    await ready(app, 'over');
    await choose(app, /^Back to Today$/);
    await app.click('.linebtn');
    assert.deepEqual(await app.js(`[...document.querySelectorAll('.menu small')].map((each) => each.textContent)`), ['Ride 10', 'Ride 1']);
    await app.click('.menu button:nth-child(2)');
    await app.wait(phase('free'));
    await app.wait(`/Next stop: /.test(document.querySelector('h1').textContent)`);
    assert.deepEqual(await app.js(`[...document.querySelectorAll('.line b')].map((each) => each.textContent)`), ['Vowels', 'ñ · ll', 'Hola', 'Names', 'el · la']);
    assert.deepEqual(app.errors, []);
  });

  test('nothing moves in CSS for those who ask for less motion', async (t) => {
    const moving = `[...document.querySelectorAll('*')].flatMap((el) => [null, '::before', '::after'].map((part) => getComputedStyle(el, part)))
      .filter((style) => /[1-9]/.test(style.transitionDuration + style.transitionDelay) || style.animationName !== 'none').length`;
    const moved = await start(t, { state: learner() });
    await moved.app.wait(phase('due'));
    assert.ok((await moved.app.js<number>(moving)) > 0);
    const still = await start(t, { state: learner(), reducedMotion: true });
    await still.app.wait(phase('due'));
    assert.equal(await still.app.js(moving), 0);
    await choose(still.app, /^Depart$/);
    await still.app.wait(phase('riding'));
    assert.equal(await still.app.js(moving), 0);
    assert.equal(await still.app.js(`getComputedStyle(document.querySelector('.page')).visibility`), 'hidden');
  });

  for (const size of SIZES) {
    for (const line of ['japanese', 'spanish', 'english']) {
      test(`free, riding and arrived fit ${size.join('x')} on the ${line} line`, async (t) => {
        const { app } = await start(t, { state: learner({ days: withToday({ status: 'done' }) }, line), size, reducedMotion: true });
        const check = async (today: boolean) => {
          await sleep(300);
          await assertSound(app);
          if (today && size[0] === 1440) await assertFits(app);
        };
        await app.wait(phase('free'));
        await check(true);
        await choose(app, /^Ride Again$/);
        await app.wait(`[...document.querySelectorAll('.leave')].some((each) => each.textContent === 'End Ride')`);
        await check(false);
        await choose(app, /^End Ride$/);
        await app.wait(phase('arrived'), 10_000);
        await check(false);
        await ready(app, 'over');
        await choose(app, /^Back to Today$/);
        await check(true);
      });
    }
  }

  for (const size of SIZES) {
    for (const line of ['japanese', 'spanish', 'english']) {
      test(`fits ${size.join('x')} on the ${line} line, locked`, async (t) => {
        const { app } = await start(t, { state: learner({}, line), size, reducedMotion: true });
        await app.wait(phase('due'));
        await sleep(300);
        await assertSound(app);
        if (size[0] === 1440) await assertFits(app);
      });
    }
  }
});

describe('a ride', () => {
  test('Depart starts it, a reload lands in it again, and it arrives when the time is up', async (t) => {
    const state = learner({ days: withToday({ status: 'partial', secondsLeft: 25 }) });
    state.lines.japanese = { ...state.lines.japanese!, cards: {}, stop: 0, step: allStops(packs.japanese)[0]!.steps.length - 2 };
    const { app, data } = await start(t, { state });
    await app.wait(phase('due'));
    await choose(app, /^Depart$/);
    await app.wait(phase('riding'));
    await app.wait(`document.querySelector('[role=timer] b')?.textContent !== ''`);
    await app.wait(`document.getElementById('ui').dataset.type === 'read'`);
    assert.ok(!(await labels(app)).includes('End Ride'));
    assert.notEqual(await focused(app), 'BODY');

    await app.js(`window.before = true; location.reload()`);
    await app.wait(`!window.before && ${phase('riding')}`);
    await app.wait(`document.querySelector('[role=timer] b') !== null`);

    // Both questions answered on the screen, so the stop is reached. Each word is introduced first.
    await app.js(`app.startRide().then(({ pack }) => void (window.items = pack.items))`);
    await app.wait(`window.items !== undefined`);
    for (let answered = 0; answered < 2; ) {
      await app.wait(`document.getElementById('ui').dataset.ready !== undefined && /intro|asking|right/.test(document.getElementById('ui').dataset.state)`);
      const { state, item } = await app.js<{ state: string; item: string }>(`({ ...document.getElementById('ui').dataset })`);
      if (state === 'asking') {
        await app.js(`document.querySelector('.cells input').focus()`);
        await app.type(await app.js<string>(`window.items[${JSON.stringify(item)}].reading`));
        await app.key('Enter');
        await app.wait(`document.getElementById('ui').dataset.state === 'right'`);
        answered++;
      } else await app.click('#next');
    }
    for (let i = 0; i < 300 && !(await app.js(`document.querySelector('[role=timer] span')?.textContent === 'Arriving'`)); i++) {
      if (i % 5 === 0) await app.key('Shift');
      await sleep(100);
    }
    assert.equal(await text(app, '[role=timer] span'), 'Arriving');
    await app.wait(phase('arrived'), 15_000);
    await heading(app, 'Done for today.');
    assert.equal(await text(app, '#face p'), '2 new words. All remembered.');
    assert.equal(await focused(app), 'Open My PC');
    // One thing to do, one thing to look at, and how long it takes.
    assert.deepEqual(await app.js(`[...document.querySelectorAll('#win button')].map((each) => each.textContent)`), ['Open My PC', 'See the Words']);
    assert.match(await text(app, '[role=timer]'), /^PC opens in0:1[0-2]$/);
    await sleep(1500);
    await assertSound(app);

    // The countdown opens the PC by itself, and only then is another ride offered.
    await logged(data, /PC opened/, 25_000);
    await app.wait(phase('free'), 25_000);
    assert.ok((await labels(app)).includes('Ride Again'));
    assert.deepEqual(app.errors, []);
  });

  test('a locked ride that runs out of time says so, and Open My PC opens at once', async (t) => {
    const { app, data } = await start(t, { state: learner({ days: withToday({ status: 'partial', secondsLeft: 3 }) }) });
    await app.wait(phase('due'));
    await choose(app, /^Depart$/);
    for (let i = 0; i < 30 && !(await app.js(phase('arrived'))); i++) {
      await app.key('Shift');
      await sleep(500);
    }
    await heading(app, 'Done for today.');
    await sleep(500);
    await choose(app, /^Open My PC$/);
    await app.wait(phase('free'));
    await logged(data, /PC opened/);
    assert.deepEqual(app.errors, []);
  });

  test('a free ride can be ended', async (t) => {
    const { app } = await start(t, { state: learner({ days: withToday({ status: 'done' }) }) });
    await app.wait(phase('free'));
    await choose(app, /^Ride Again$/);
    await app.wait(phase('riding'));
    await app.wait(`[...document.querySelectorAll('.leave')].some((each) => each.textContent === 'End Ride')`);
    await sleep(800);
    assert.deepEqual(app.errors, []);
    await choose(app, /^End Ride$/);
    await app.wait(phase('arrived'), 10_000);
    await heading(app, 'Ride over.');
    assert.ok(!(await labels(app)).includes('Open My PC'));
    await ready(app, 'over');
    await choose(app, /^Back to Today$/);
    await app.wait(`/^Next stop:/.test(document.querySelector('.page h1')?.textContent)`);
    assert.ok((await labels(app)).includes('Ride Again'));
    assert.deepEqual(app.errors, []);
  });
});

describe('the page and main', () => {
  for (const [what, code] of [
    ['an uncaught error', `setTimeout(() => { throw new Error('broken on purpose') })`],
    ['an unhandled rejection', `void Promise.reject(new Error('broken on purpose'))`],
  ]) {
    test(`stops beating after ${what}, so that the PC is let go`, async (t) => {
      const { app, data } = await start(t, { state: learner() });
      await app.wait(phase('due'));
      await logged(data, / locked\n/);
      await app.js(`${code}; true`);
      await logged(data, /lock released: the screen stopped responding/, 12_000);
    });
  }

  test('a resize observer that could not tell of every change is not a broken page', async (t) => {
    const { app } = await start(t, { state: learner() });
    await app.wait(phase('due'));
    // An observer that changes the size of what it observes makes the browser raise this error.
    await app.js(`window.seen = []; addEventListener('error', (event) => seen.push(event.message));
      const box = document.body.appendChild(document.createElement('div'));
      let times = 0;
      new ResizeObserver(() => { if (times < 3) box.style.height = ++times * 10 + 'px'; }).observe(box);
      true`);
    await app.wait(`window.seen.length > 0`);
    assert.match(await app.js<string>(`window.seen[0]`), /^ResizeObserver loop/);
    assert.equal(await app.js(`document.documentElement.dataset.broken ?? 'no'`), 'no');
  });

  test('loads itself again after an error while unlocked, once a minute at most', async (t) => {
    const { app } = await start(t, { state: learner({ days: withToday({ status: 'done' }) }) });
    await app.wait(phase('free'));
    const fail = `window.before = true; setTimeout(() => { throw new Error('broken on purpose') }); true`;
    await app.js(fail);
    await app.wait(`!window.before && ${phase('free')}`);
    await app.js(fail);
    await app.wait(`document.documentElement.dataset.broken === 'true'`);
    await sleep(1000);
    assert.equal(await app.js(`window.before`), true);
  });

  test('a page that broke again within the minute loads itself once the minute is over', async (t) => {
    const { app } = await start(t, { state: learner({ days: withToday({ status: 'done' }) }) });
    await app.wait(phase('free'));
    // The page's clock stands still, 57 seconds after it last loaded itself again, and its long waits are
    // kept for the test to run.
    await app.js(`(() => {
      const now = Date.now(), later = window.setTimeout.bind(window);
      Date.now = () => now;
      sessionStorage.setItem('reloaded', String(now - 57_000));
      window.waits = [];
      window.setTimeout = (fn, ms) => ms > 1000 ? window.waits.push({ fn, ms }) : later(fn, ms);
      window.before = true;
      later(() => { throw new Error('broken on purpose') });
    })(); true`);
    await app.wait(`window.waits.length > 0`);
    assert.deepEqual(await app.js(`window.waits.map((each) => each.ms)`), [3000]);
    assert.equal(await app.js(`window.before`), true, 'not before the minute is over');
    // The minute is over.
    await app.js(`(() => { const at = Date.now() + 3000; Date.now = () => at; window.waits[0].fn(); })(); true`);
    await app.wait(`!window.before && ${phase('free')}`);
  });

  test('a page that cannot be drawn loads itself again while unlocked', async (t) => {
    const { app } = await start(t, { state: learner({ days: withToday({ status: 'done' }) }) });
    await app.wait(phase('free'));
    await app.js(`window.before = true`);
    await breakThenRide(app);
    await app.wait(`!window.before && document.querySelector('.side') !== null`);
  });

  test('a page that cannot be drawn stops beating while locked', async (t) => {
    const { app, data } = await start(t, { state: learner() });
    await app.wait(phase('due'));
    await logged(data, / locked\n/);
    await breakThenRide(app);
    await logged(data, /lock released: the screen stopped responding/, 12_000);
  });

  test('tells main of input at most once a second', async (t) => {
    const { app } = await start(t, { state: learner() });
    await app.wait(phase('due'));
    // The bridge cannot be replaced, so the page says how often it has called.
    const count = () => app.js<number>(`Number(document.documentElement.dataset.activity ?? 0)`);
    const before = await count();
    // All in one turn of the page, so that no clock can come between them.
    const press = `dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }))`;
    await app.js(`for (let i = 0; i < 10; i++) ${press}; true`);
    assert.ok((await count()) - before <= 1);
    await sleep(1100);
    await app.key('Shift');
    assert.ok((await count()) - before >= 1);
  });

  test('does not draw while the window is hidden, goes on beating, and draws again when shown', async (t) => {
    const { app, data } = await start(t, { state: learner({ days: withToday({ status: 'done' }), settings: { ...learner().settings, startWithWindows: true } }), args: ['--background'] });
    await app.wait(phase('free'));
    await app.wait(`document.documentElement.dataset.drawing === 'false'`);
    const beats = () => app.js<number>(`Number(document.documentElement.dataset.beats ?? 0)`);
    const hidden = await beats();
    await app.wait(`Number(document.documentElement.dataset.beats) >= ${hidden + 2}`);
    // A second start of the app brings the first one's window up, and ends.
    const second = startApp({ data });
    t.after(() => void (second.exitCode === null && second.kill()));
    await within(once(second, 'exit'), 'the second start to end');
    await app.wait(`document.documentElement.dataset.drawing === 'true'`);
    const shown = await beats();
    await app.wait(`Number(document.documentElement.dataset.beats) >= ${shown + 2}`);
  });
});
