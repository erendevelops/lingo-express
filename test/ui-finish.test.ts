// The finish screen and the line of stops, after rides answered through the bridge.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { allStops } from '../src/engine/pack.ts';
import type { AppState } from '../src/shared/types.ts';
import type { Driver } from '../tools/drive.ts';
import { at, packs } from './ride-common.ts';
import { all, assertScreen, inTurkish, resize } from './turkish-common.ts';
import { assertSound, choose, heading, labels, learner, phase, root, SIZES, start, text, TODAY, withToday, type Start } from './ui-common.ts';

const japanese = allStops(packs.japanese);

/** Answers this many steps of the running ride through the bridge, the first meaning asked wrongly when `miss`. */
const answer = (app: Driver, count: number, miss = false) => app.js(`(async () => {
  let missed = ${!miss}, left = ${count};
  let { steps, pack } = await app.startRide();
  while (left > 0 && steps.length) {
    for (const step of steps.slice(0, left)) {
      const item = pack.items[step.item];
      if (step.type === 'trace') await app.traced(step.key, true);
      else {
        let right = step.type === 'recognise' ? item.reading : step.type === 'meaning' ? item.meaning
          : step.answer ?? (step.ask === 'reading' ? item.reading : item.text);
        if (!missed && step.type === 'meaning') { right = 'no such thing'; missed = true; }
        await app.answer(step.key, right);
      }
      left--;
    }
    if (left > 0) steps = await app.more();
  }
  return true;
})()`);

/** The learner on the day the app was set up, whose rides are free and still move on. */
function fresh(stop: string, step: number, change: Partial<AppState> = {}, line: 'japanese' | 'spanish' = 'japanese'): AppState {
  const state = at(line, stop, step, { fresh: true, change: { days: { [TODAY]: { status: 'welcome' } }, ...change } });
  state.lines[line]!.rides = 0;
  return state;
}

/** A free ride of this many answers, ended with End Ride. */
async function ride(t: TestContext, o: Start, count: number, miss = false) {
  const started = await start(t, o);
  const { app } = started;
  await app.wait(phase('free'));
  await choose(app, /^(Ride Again|Depart|Yola Çık|Bir Daha Bin)$/);
  await app.wait(`[...document.querySelectorAll('.leave')].some((each) => /^(End Ride|Yolculuğu Bitir)$/.test(each.textContent))`);
  if (count) await answer(app, count, miss);
  await choose(app, /^(End Ride|Yolculuğu Bitir)$/);
  await app.wait(phase('arrived'), 10_000);
  return started;
}

/** Each stop of the line as a screen reader reads it. */
const read = (app: Driver) => app.js<string[]>(`[...document.querySelectorAll('.line li')].map((li) =>
  [...li.children].filter((el) => !el.matches('[aria-hidden]')).map((el) => el.textContent).join(''))`);
/** The names of the stops there is room for. */
const inSight = (app: Driver) => all(app, '.line li:not(.sr) b');
/** Words under or over different stops that touch. */
const overlapping = (app: Driver) => app.js<string[]>(`(() => {
  const words = [...document.querySelectorAll('.line li:not(.sr)')].flatMap((li, stop) => [...li.querySelectorAll('b, em')].flatMap((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return [...range.getClientRects()].map((box) => ({ stop, box, text: el.textContent }));
  }));
  return words.flatMap((a, i) => words.slice(i + 1).filter((b) => a.stop !== b.stop
    && a.box.left < b.box.right - 0.5 && b.box.left < a.box.right - 0.5 && a.box.top < b.box.bottom - 0.5 && b.box.top < a.box.bottom - 0.5)
    .map((b) => a.text + ' / ' + b.text));
})()`);

async function atEverySize(app: Driver, check: () => Promise<void> = async () => {}) {
  for (const [width, height] of SIZES) {
    await resize(app, width, height);
    await assertSound(app);
    assert.deepEqual(await overlapping(app), [], `${width}x${height}`);
    await check();
  }
}

test('Today shows every stop of the unit, with the current one’s share of steps done', async (t) => {
  const state = at('japanese', 'hiragana-ka', 13);
  const { app } = await start(t, { state, reducedMotion: true });
  await app.wait(phase('due'));
  assert.equal(await text(app, '.sect h2'), packs.japanese.units[0]!.name);
  assert.equal(await text(app, '.sect span'), '1 of 18 stops done');
  const said = await read(app);
  assert.equal(said.length, 18);
  assert.deepEqual(said.slice(0, 3), ['あ, done', 'か, you’re here, 59% done', 'さ, to come']);
  assert.equal(await text(app, '.line .here em'), 'you’re here');
  assert.equal(await app.js(`document.querySelector('.line .here').style.getPropertyValue('--part')`), '59');
  assert.equal(await app.js(`document.querySelector('.line b').lang`), 'ja');
  assert.equal(await app.js(`document.querySelectorAll('.line .did i svg').length`), 1);
  await atEverySize(app, async () => {
    const shown = await inSight(app);
    assert.ok(shown.includes('か'), shown.join());
    if (await app.js<number>('innerWidth') > 1000) assert.equal(shown.length, 18);
    else assert.ok(shown.length > 6 && shown.length < 18, shown.join());
  });
});

test('where the stops do not all fit, the current one stays in sight and the track runs off the cut side', async (t) => {
  const last = japanese.at(-1)!;
  const { app } = await start(t, { state: at('japanese', last.id, 0), size: [760, 760], reducedMotion: true });
  await app.wait(phase('due'));
  const shown = await inSight(app);
  assert.equal(shown.at(-1), last.name);
  assert.ok(shown.length < 18 && !shown.includes(japanese[0]!.name), shown.join());
  const [left, right] = await app.js<number[]>(`(() => {
    const rail = document.querySelector('.stoprail');
    return [parseFloat(rail.style.getPropertyValue('--left')), parseFloat(rail.style.getPropertyValue('--right'))];
  })()`);
  assert.equal(left, 0);
  assert.ok(right! > 0);
  assert.equal(await text(app, '.sect span'), '17 of 18 stops done');
});

test('in the middle of the line the track runs off both sides', async (t) => {
  const here = japanese[8]!;
  const { app } = await start(t, { state: at('japanese', here.id, 0), size: [760, 760], reducedMotion: true });
  await app.wait(phase('due'));
  const shown = await inSight(app);
  const place = shown.indexOf(here.name);
  assert.ok(place > 0 && place < shown.length - 1, shown.join());
  assert.ok(!shown.includes(japanese[0]!.name) && !shown.includes(japanese.at(-1)!.name), shown.join());
  assert.deepEqual(await app.js(`(() => {
    const rail = document.querySelector('.stoprail');
    return [parseFloat(rail.style.getPropertyValue('--left')), parseFloat(rail.style.getPropertyValue('--right'))];
  })()`), [0, 0]);
});

test('stops out of sight do not make room above the line', async (t) => {
  const packs = await mkdtemp(join(tmpdir(), 'fl-packs-'));
  t.after(() => rm(packs, { recursive: true, force: true }));
  await cp(join(root, 'packs', 'japanese'), join(packs, 'japanese'), { recursive: true });
  const file = join(packs, 'japanese', 'units', 'hiragana.json');
  const unit = JSON.parse(await readFile(file, 'utf8')) as { stops: { name: string }[] };
  for (const stop of unit.stops) stop.name = `${stop.name}という名前の長い駅`;
  await writeFile(file, JSON.stringify(unit));
  const { app } = await start(t, { state: at('japanese', japanese[8]!.id, 0), size: [760, 760], reducedMotion: true, env: { FORCELANGUAGE_PACKS: packs } });
  await app.wait(phase('due'));
  assert.ok((await inSight(app)).length < 18);
  const [set, needed] = await app.js<number[]>(`(() => {
    const rail = document.querySelector('.stoprail');
    const set = parseFloat(rail.style.getPropertyValue('--head'));
    rail.style.removeProperty('--head');
    return [set, Math.max(...[...document.querySelectorAll('.line li:not(.sr) b')].map((b) => b.offsetHeight))];
  })()`);
  assert.equal(set, needed);
});

test('the five stops of a course with longer names are all there, whole', async (t) => {
  const state = at('spanish', 'enye-ll', 0);
  for (const each of [state, inTurkish(state)]) {
    const { app } = await start(t, { state: each, reducedMotion: true });
    await app.wait(phase('due'));
    await atEverySize(app, async () => assert.equal((await inSight(app)).length, 5));
  }
});

for (const [from, count, sentence] of [
  [0, 5, 'You started か.'],
  [8, 3, 'You got past halfway in か.'],
  [17, 2, 'You nearly finished か.'],
  [20, 2, 'You finished か.'],
  [20, 5, 'You finished か and started さ.'],
  [21, 25, 'You finished か and さ, and started た.'],
] as const) {
  test(`after ${count} steps from step ${from}: “${sentence}”`, async (t) => {
    const { app } = await ride(t, { state: fresh('hiragana-ka', from), reducedMotion: true }, count);
    assert.equal(await text(app, '.head p'), sentence);
    // Ended with End Ride, so not the day's ride yet.
    assert.equal(await text(app, 'h1'), 'Ride over.');
    assert.equal(await app.js(`document.querySelector('.head p .course-text').lang`), 'ja');
  });
}

test('the finish screen says what was done, and what comes back', async (t) => {
  const { app } = await ride(t, { state: fresh('hiragana-ka', 0) }, 22 + 13, true);
  // The ticks, the ring and the signs are still to land.
  const hidden = () => app.js<number>(`[...document.querySelectorAll('.signs li, .wds li, .backs li, .line i')].filter((el) => el.style.opacity === '0').length`);
  assert.ok((await hidden()) > 0);
  assert.equal(await text(app, '.head p'), 'You finished か and got past halfway in さ.');
  assert.equal(await text(app, '.sum h2'), 'What You Did Today');
  const signs = await all(app, '.signs li');
  const words = await all(app, '.wds b');
  assert.deepEqual(await all(app, '.sum h3'), [`${signs.length + words.length} right first time`, '1 comes back tomorrow']);
  assert.ok(signs.includes('か') && signs.includes('き'), signs.join());
  assert.deepEqual(await all(app, '.backs b'), ['あか']);
  assert.equal(await text(app, '.backs li'), 'あかakared');
  assert.ok(!words.includes('あか'), 'answered right later, and still only among what comes back');
  assert.equal(await text(app, '.sect span'), '2 of 18 stops done');
  assert.deepEqual(await all(app, '.line em'), ['done today', 'you’re here']);
  // A stop finished today is read as that, and only once.
  assert.deepEqual((await read(app)).slice(0, 2), ['あ, done', 'か, done today']);
  assert.match(await text(app, '.pass small'), /Ride 1$/);
  assert.ok((await labels(app)).includes('Ride Again'));
  // What was done comes before the week, so it is also first where the two are one under the other.
  assert.deepEqual(await all(app, '.cols h2'), ['What You Did Today', 'This Week']);
  // Once it has all landed.
  await sleep(2500);
  assert.equal(await hidden(), 0);
  await atEverySize(app);
});

test('a finish screen with about forty items scrolls under its heading', async (t) => {
  const state = fresh('hiragana-a', 0, { settings: { ...learner().settings, minutes: 10 } });
  const { app } = await ride(t, { state, size: [760, 760], reducedMotion: true }, 100);
  const items = await app.js<number>(`document.querySelectorAll('.signs li, .wds li, .backs li').length`);
  assert.ok(items >= 35, String(items));
  await app.js(`document.querySelector('.page').scrollTop = 9999`);
  await sleep(300);
  const [top, page, button, bottom] = await app.js<number[]>(`(() => {
    const box = (selector) => document.querySelector(selector).getBoundingClientRect();
    return [box('.head').top, box('.page').top, box('.go button').bottom, box('.page').bottom];
  })()`);
  assert.ok(Math.abs(top! - page!) < 1, 'the heading stays at the top');
  assert.ok(button! < bottom!);
  await assertSound(app);
});

test('with less motion everything stands where it belongs at once', async (t) => {
  const { app } = await ride(t, { state: fresh('hiragana-ka', 20), reducedMotion: true }, 5);
  assert.deepEqual(await app.js(`[...document.querySelectorAll('.page *')].filter((el) => el.style.opacity === '0' || /translate3d\\((?!0px, ?0px)/.test(el.style.transform)).map((el) => el.tagName + ' ' + el.className + ' ' + el.style.cssText)`), []);
});

test('an extra ride is “Ride over.”, and moves nothing', async (t) => {
  const state = learner({ days: withToday({ status: 'done' }) });
  const { app } = await ride(t, { state, reducedMotion: true }, 6);
  await heading(app, 'Ride over.');
  assert.match(await text(app, '.head p'), /^You practised (\d+ signs?)?( and )?(\d+ words?)?\.$/);
  assert.equal(await text(app, '.sum h2'), 'What You Did on This Ride');
  assert.deepEqual(await all(app, '.line em'), ['you’re here']);
  assert.match(await text(app, '.pass small'), /Ride 9$/);
});

test('a ride ended with nothing answered keeps what comes back', async (t) => {
  const { app } = await ride(t, { state: learner({ days: withToday({ status: 'done' }) }), reducedMotion: true }, 0);
  assert.equal(await text(app, '.head p'), 'Your place is saved.');
  assert.deepEqual(await all(app, '.cols h2'), ['This Week', 'Coming Back Next']);
});

test('a free ride that runs past 04:00 into an open day is “Ride over.”', async (t) => {
  // The day of the welcome is the 6th until four in the morning of the 7th.
  const env = { FORCELANGUAGE_NOW: '2027-01-07T03:55:00', FORCELANGUAGE_SPEED: '20' };
  const { app } = await start(t, { state: learner({ days: withToday({ status: 'welcome' }) }), reducedMotion: true, env });
  await app.wait(phase('free'));
  await choose(app, /^(Ride Again|Depart)$/);
  await app.wait(phase('riding'));
  for (let i = 0; i < 80 && !(await app.js(phase('arrived'))); i++) {
    await app.key('Shift');
    await sleep(500);
  }
  await app.wait(phase('arrived'), 10_000);
  assert.equal(await app.js(`app.snapshot().then((s) => s.result.complete && !s.result.extra && s.week[s.today].state === 'today')`), true);
  assert.equal(await text(app, 'h1'), 'Ride over.');
});

test('the last stop of the line has its own sentence, and nowhere left to be', async (t) => {
  const last = japanese.at(-1)!;
  const { app } = await ride(t, { state: fresh(last.id, 0), reducedMotion: true }, last.steps.length);
  assert.equal(await text(app, '.head p'), `You finished ${last.name}. That was the last stop on the line.`);
  assert.equal(await text(app, '.sect span'), '18 of 18 stops done');
  assert.deepEqual(await all(app, '.line em'), ['done today']);
  assert.equal((await read(app)).filter((each) => each.includes(', done')).length, 18);
  await atEverySize(app);
  // A ride of practice goes to the last stop.
  await choose(app, /^Ride Again$/);
  await app.wait(phase('riding'));
  await app.wait(`document.querySelector('.stops .step') !== null`);
  assert.equal((await all(app, '.stops .step')).at(-1), last.name);
});

test('a locked ride with nothing left to do is done for today, and arrives at the stop you are at', async (t) => {
  const state = at('japanese', 'hiragana-ka', 20, { change: { days: withToday({ status: 'partial', secondsLeft: 60 }) } });
  const { app } = await start(t, { state });
  await app.wait(phase('due'));
  await choose(app, /^Depart$/);
  await app.wait(phase('riding'));
  await app.wait(`document.querySelector('.stops .step') !== null`);
  assert.equal((await all(app, '.stops .step')).at(-1), 'か');
  await answer(app, 2);
  // As the screen does when main has no more to give, and then drawn again from main.
  await app.js(`app.endRide().then(() => true)`);
  await app.js(`location.reload()`);
  await app.wait(phase('arrived'), 10_000);
  await heading(app, 'Done for today.');
  assert.ok((await labels(app)).includes('Open My PC'));
  assert.equal(await text(app, '.line .here b'), 'さ');
});

test('the finish screen follows the interface into Turkish', async (t) => {
  const { app } = await ride(t, { state: fresh('hiragana-ka', 0), reducedMotion: true }, 22 + 13, true);
  await app.js(`document.querySelector('[data-page=settings]').click()`);
  await app.wait(`document.querySelector('[data-ui=tr]') !== null`);
  await app.js(`document.querySelector('[data-ui=tr]').click()`);
  await app.wait(`document.documentElement.lang === 'tr'`);
  await app.js(`document.querySelector('[data-page=today]').click()`);
  await app.wait(`document.querySelector('.sum') !== null`);
  assert.equal(await text(app, 'h1'), 'Yolculuk bitti.');
  assert.equal(await text(app, '.head p'), 'か durağını bitirdin, さ durağının yarısını geçtin.');
  assert.equal(await text(app, '.sect span'), '18 duraktan 2 tanesi bitti');
  assert.equal(await text(app, '.sum h2'), 'Bugün Ne Yaptın?');
  assert.deepEqual(await all(app, '.line em'), ['bugün bitti', 'buradasın']);
  await assertScreen(app);
});
