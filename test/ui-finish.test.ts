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

/** Answers this many of the course's own steps through the bridge, the first meaning asked wrongly when `miss`. */
const answer = (app: Driver, count: number, miss = false) => app.js(`(async () => {
  let missed = ${!miss}, left = ${count};
  let { steps, pack } = await app.startRide();
  while (left > 0 && steps.length) {
    for (let i = 0; i < steps.length && left > 0; i++) {
      const step = steps[i], item = pack.items[step.item];
      if (step.type === 'trace') await app.traced(step.key, true);
      else {
        let right = { recognise: item.reading, meaning: item.meaning, recall: item.text }[step.type]
          ?? step.answer ?? (step.ask === 'reading' ? item.reading : item.text);
        if (!missed && step.type === 'meaning') { right = 'no such thing'; missed = true; }
        const { again } = await app.answer(step.key, right);
        // A missed question comes back, which moves nothing on.
        if (again) steps.splice(i + 1 + again.after, 0, again.step);
      }
      if (!step.key.startsWith('again:')) left--;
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

/** A free ride of this many answers, ended with End Ride, up to its last sign. */
async function ride(t: TestContext, o: Start, count: number, miss = false) {
  const started = await start(t, o);
  const { app } = started;
  await app.wait(phase('free'));
  await choose(app, /^(Ride Again|Depart|Yola Çık|Bir Daha Bin)$/);
  await app.wait(`[...document.querySelectorAll('.leave')].some((each) => /^(End Ride|Yolculuğu Bitir)$/.test(each.textContent))`);
  if (count) await answer(app, count, miss);
  await choose(app, /^(End Ride|Yolculuğu Bitir)$/);
  await app.wait(phase('arrived'), 10_000);
  await app.wait(OVER);
  return started;
}

/** The last sign takes input. */
const OVER = `document.getElementById('ui').dataset.state === 'over' && document.getElementById('ui').dataset.ready !== undefined`;
const toToday = async (app: Driver) => {
  await choose(app, /^(Back to Today|Bugün Sayfasına Dön)$/);
  await app.wait(`document.querySelector('.line') !== null`);
};
const steps = (stop: number) => japanese[stop]!.steps.length;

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
  assert.deepEqual(said.slice(0, 3), ['あ, done', `か, you’re here, ${Math.round(1300 / steps(1))}% done`, 'さ, to come']);
  assert.equal(await text(app, '.line .here em'), 'you’re here');
  assert.equal(await app.js(`document.querySelector('.line .here').style.getPropertyValue('--part')`), String(Math.round(1300 / steps(1))));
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
  const last = packs.japanese.units[0]!.stops.at(-1)!;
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

for (const [what, count, line] of [
  ['only signs', 5, '5 new signs. All remembered.'],
  ['one sign', 1, '1 new sign. All remembered.'],
  ['nothing', 0, 'Your place is saved.'],
] as const) {
  test(`the end of a ride with ${what} says “${line}”`, async (t) => {
    const { app } = await ride(t, { state: fresh('hiragana-ka', 0), reducedMotion: true }, count);
    // Ended with End Ride, so not the day's ride yet.
    assert.equal(await text(app, '#face h1'), 'Ride over.');
    assert.equal(await text(app, '#face p'), line);
    assert.deepEqual(await all(app, '#win button'), count ? ['Back to Today', 'See the Words'] : ['Back to Today']);
    assert.equal(await text(app, '[role=timer]'), '', 'no PC to open, and so no countdown');
  });
}

test('the words of the ride are shown when asked for, what comes back first', async (t) => {
  const { app } = await ride(t, { state: fresh('hiragana-ka', 0) }, steps(1), true);
  const words = japanese[1]!.items.length - 5;
  assert.equal(await text(app, '#face p'), `5 new signs and ${words} new words. 1 to practise again tomorrow.`);
  assert.equal(await app.js(`document.querySelectorAll('.learnt').length`), 0);
  await atEverySize(app);
  await choose(app, /^See the Words$/);
  assert.deepEqual(await all(app, '#win button'), ['Back to Today']);
  const rows = await all(app, '.learnt li');
  assert.equal(rows.length, 5 + words);
  assert.match(rows[0]!, /again tomorrow$/);
  assert.equal(rows.filter((row) => row.includes('again tomorrow')).length, 1);
  assert.equal(await app.js(`document.querySelector('.learnt b').lang`), 'ja');
  assert.equal(await app.js(`document.activeElement.className`), 'learnt');
  await atEverySize(app);
});

test('Today after a ride shows how far the line has got', async (t) => {
  const { app } = await ride(t, { state: fresh('hiragana-ka', 0) }, steps(1) + 13);
  await toToday(app);
  assert.equal(await text(app, '.sect span'), '2 of 18 stops done');
  assert.deepEqual(await all(app, '.line em'), ['done today', 'you’re here']);
  // A stop finished today is read as that, and only once.
  assert.deepEqual((await read(app)).slice(0, 2), ['あ, done', 'か, done today']);
  assert.ok((await labels(app)).includes('Ride Again'));
  assert.equal(await text(app, '.notice p'), 'Ride 2. You last stopped at か.');
  assert.equal(await app.js(`document.getElementById('ui').hidden`), true);
  // The ticks and the ring land.
  await sleep(2500);
  assert.equal(await app.js(`[...document.querySelectorAll('.line i')].filter((el) => el.style.opacity === '0').length`), 0);
  await atEverySize(app);
});

test('about forty words scroll on their sign, with the button in sight', async (t) => {
  const state = fresh('hiragana-a', 0, { settings: { ...learner().settings, minutes: 10 } });
  const { app } = await ride(t, { state, size: [760, 760], reducedMotion: true }, 100);
  await choose(app, /^See the Words$/);
  const items = await app.js<number>(`document.querySelectorAll('.learnt li').length`);
  assert.ok(items >= 35, String(items));
  const [content, room, button, bottom] = await app.js<number[]>(`(() => {
    const list = document.querySelector('.learnt');
    return [list.scrollHeight, list.clientHeight, document.getElementById('next').getBoundingClientRect().bottom, document.getElementById('win').getBoundingClientRect().bottom];
  })()`);
  assert.ok(content! > room!, `${content} in ${room}`);
  assert.ok(button! < bottom!);
  await assertSound(app);
});

test('with less motion everything stands where it belongs at once', async (t) => {
  const { app } = await ride(t, { state: fresh('hiragana-ka', steps(1) - 2), reducedMotion: true }, 5);
  const moved = (within: string) => app.js(`[...document.querySelectorAll('${within}')].filter((el) => el.style.opacity === '0' || /translate3d\\((?!0px, ?0px)/.test(el.style.transform)).map((el) => el.tagName + ' ' + el.className + ' ' + el.style.cssText)`);
  assert.deepEqual(await moved('#win *'), []);
  await toToday(app);
  assert.deepEqual(await moved('.page *'), []);
});

test('an extra ride is “Ride over.”, and moves nothing', async (t) => {
  const state = learner({ days: withToday({ status: 'done' }) });
  const { app } = await ride(t, { state, reducedMotion: true }, 6);
  assert.equal(await text(app, '#face h1'), 'Ride over.');
  assert.match(await text(app, '#face p'), /^You practised (\d+ signs?)?( and )?(\d+ words?)?\. All remembered\.$/);
  await toToday(app);
  assert.deepEqual(await all(app, '.line em'), ['you’re here']);
  assert.equal(await text(app, '.notice p'), 'Done for today.');
  await app.click('[data-page=map]');
  assert.match(await text(app, '.pass small'), /Ride 10$/);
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
  assert.equal(await text(app, '#face h1'), 'Ride over.');
});

test('after the last stop of the line there is nowhere left to be', async (t) => {
  const last = japanese.at(-1)!;
  const { app } = await ride(t, { state: fresh(last.id, 0), reducedMotion: true }, last.steps.length);
  await toToday(app);
  assert.equal(await text(app, '.page h1'), 'You’ve reached the end of the line.');
  assert.equal(await text(app, '.sect span'), '10 of 10 stops done');
  assert.deepEqual(await all(app, '.line em'), ['done today']);
  assert.equal((await read(app)).filter((each) => each.includes(', done')).length, 10);
  await atEverySize(app);
  // There is still practice to ride for.
  await choose(app, /^Ride Again$/);
  await app.wait(phase('riding'));
  await app.wait(`document.getElementById('ui').dataset.state === 'asking'`);
});

test('a locked ride is done for today, counts down to the PC, and waits longer for who reads the words', async (t) => {
  const state = at('japanese', 'hiragana-ka', steps(1) - 2, { change: { days: withToday({ status: 'partial', secondsLeft: 60 }) } });
  const { app } = await start(t, { state });
  await app.wait(phase('due'));
  await choose(app, /^Depart$/);
  await app.wait(phase('riding'));
  await app.wait(`document.getElementById('ui').dataset.state === 'asking'`);
  await answer(app, 2);
  // As the screen does when main has no more to give, and then drawn again from main.
  await app.js(`app.endRide().then(() => true)`);
  await app.js(`location.reload()`);
  await app.wait(phase('arrived'), 10_000);
  await app.wait(OVER);
  await heading(app, 'Done for today.');
  assert.deepEqual(await all(app, '#win button'), ['Open My PC', 'See the Words']);
  const left = async () => Number((await text(app, '[role=timer] b')).split(':')[1]);
  assert.equal(await text(app, '[role=timer] span'), 'PC opens in');
  const before = await left();
  assert.ok(before <= 12, String(before));
  await sleep(1500);
  assert.ok((await left()) < before);
  await choose(app, /^See the Words$/);
  await sleep(1200);
  assert.ok((await left()) > 30);
  await choose(app, /^Open My PC$/);
  await app.wait(phase('free'));
  await app.wait(`document.querySelector('.line .here') !== null`);
  assert.equal(await text(app, '.line .here b'), 'さ');
});

test('the end of a ride and Today after it are in Turkish', async (t) => {
  const { app } = await ride(t, { state: inTurkish(fresh('hiragana-ka', 0)), reducedMotion: true }, steps(1) + 13, true);
  assert.equal(await text(app, '#face h1'), 'Yolculuk bitti.');
  assert.match(await text(app, '#face p'), /^\d+ yeni .+ öğrendin\. Yarın tekrar çalışacakların: 1\.$/);
  await assertScreen(app);
  await choose(app, /^Kelimeleri Gör$/);
  assert.match((await all(app, '.learnt li'))[0]!, /yarın tekrar$/);
  await assertScreen(app);
  await toToday(app);
  assert.equal(await text(app, '.sect span'), '18 duraktan 2 tanesi bitti');
  assert.deepEqual(await all(app, '.line em'), ['bugün bitti', 'buradasın']);
  await assertScreen(app);
});
