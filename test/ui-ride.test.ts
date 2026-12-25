// The lessons and the full ride, in the real app started by tools/drive.ts.
import { describe, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { allStops } from '../src/engine/pack.ts';
import type { Driver } from '../tools/drive.ts';
import { assertSound, focused, labels, log, phase, root, saved, SIZES, start, text, TODAY, withToday } from './ui-common.ts';
import { inTurkish, resize, turkish } from './turkish-common.ts';
import { en } from '../src/renderer/text/en.ts';
import { tr } from '../src/renderer/text/tr.ts';
import { packs, stopIndex, stepAt, at, UI, screen, ready, after, depart, ride, introducing, plate, step, press, answer, rideOn, progress } from './ride-common.ts';

describe('a whole ride', () => {
  test('a first Japanese ride answered rightly, strokes drawn by pointer, arrives with its stop done', async (t) => {
    // With 90 seconds, the ride takes no more steps once the stop is done, if it took at least one.
    const state = at('japanese', 'hiragana-a', 0, { fresh: true, change: { days: withToday({ status: 'partial', secondsLeft: 90 }) } });
    const { app, data } = await ride(t, { state });
    const seen = await rideOn(app, 'japanese', () => app.js(`document.documentElement.dataset.phase === 'arrived'`));
    assert.deepEqual([...new Set(seen.filter((s) => s.state === 'asking').map((s) => s.type))], ['trace', 'recognise', 'meaning', 'build', 'recall', 'read']);
    assert.equal(seen.filter((s) => s.state === 'asking').length, allStops(packs.japanese)[0]!.steps.length);
    assert.ok(seen.some((s) => s.state === 'intro'));
    const line = await progress(data);
    assert.deepEqual([line.stop, line.step], [1, 0]);
    assert.ok(Object.values(line.cards).every((card) => card.lastCorrect));
    await ready(app, 'over');
    assert.equal(await text(app, '#face h1'), 'Done for today.');
    assert.equal(await text(app, '#face p'), '5 new signs and 5 new words. All remembered.');
    assert.equal(await focused(app), 'Open My PC');
    await assertSound(app);
  });

  test('the whole el · la stop, with “rojo” in the wrong place, which comes back', async (t) => {
    const { app, data } = await ride(t, { state: at('spanish', 'el-la', 0, { fresh: true }) });
    let failed = false;
    let back = false;
    await rideOn(app, 'spanish', async () => {
      const s = await screen(app);
      if (!failed && s.type === 'order' && s.item === 'la casa roja' && s.state === 'asking') {
        failed = true;
        await ready(app);
        for (const tile of ['la', 'casa', 'rojo']) await press(app, '.pick.coupler', tile);
        await app.wait(`document.querySelector('.car.no') !== null`);
        await ready(app, 'wrong');
        const said = await text(app, '#msg');
        assert.match(said, /^It goes “la casa roja”/);
        assert.match(said, /Casa is a “la” word, so “rojo” has to become “roja” to couple\./);
        // The right carriages roll in where the wrong one was, and the screen stays.
        await app.wait(`[...document.querySelectorAll('.bay .car:not([inert]), .bay .car[data-right]')].map((each) => each.textContent).includes('roja')`);
        await sleep(3000);
        assert.equal((await screen(app)).key, s.key);
        assert.equal((await progress(data, 'spanish')).cards['la casa roja']!.lastCorrect, false);
        await app.key('Enter');
        await after(app, s.key);
      }
      // Asked once more in the same ride.
      back ||= s.key.startsWith('again:1:') && s.item === 'la casa roja';
      return back && (await progress(data, 'spanish')).stop === stopIndex('spanish', 'el-la') + 1;
    });
    assert.ok(failed);
    assert.deepEqual(app.errors, []);
  });

  test('completes with reduced motion', async (t) => {
    const state = at('japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'read'), { change: { days: withToday({ status: 'partial', secondsLeft: 90 }) } });
    const { app, data } = await ride(t, { state, reducedMotion: true });
    // Right answers move on by themselves too.
    await ready(app);
    await sleep(1100);
    for (let i = 0; i < 2; i++) {
      const { key } = await screen(app);
      await answer(app, 'japanese');
      await ready(app, 'right');
      assert.equal(await app.js(`document.querySelector('.cells').classList.contains('good')`), true);
      if (i === 0) await after(app, key);
    }
    await app.wait(phase('arrived'), 15_000);
    assert.equal((await progress(data)).stop, 1);
    assert.deepEqual(app.errors, []);
  });
});

describe('a missed question', () => {
  test('comes back after three others, its answers moved, and a second time at most', async (t) => {
    const { app, data } = await ride(t, { state: at('japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'recognise')) });
    await ready(app);
    const missed = (await screen(app)).item;
    const seen: string[] = [];
    for (let asked = 0; asked < 11; asked++) {
      const s = await screen(app);
      seen.push(s.key);
      const right = s.item !== missed;
      await answer(app, 'japanese', right);
      await ready(app, right ? 'right' : 'wrong');
      await app.key('Enter');
      await after(app, s.key);
    }
    const again = seen.flatMap((key, i) => (key.startsWith('again:') ? [i] : []));
    assert.deepEqual(again, [4, 8], seen.join());
    // Main has gone the same way.
    assert.equal((await progress(data)).step, stepAt('japanese', 'hiragana-a', 'recognise') + 9);
    assert.deepEqual(app.errors, []);
  });
});

describe('a ride that main cannot go on with', () => {
  /** Has the page's next call of this name refused, once, by stopping it where the runner makes it. */
  async function refuse(app: Driver, call: 'more' | 'endRide') {
    const bundle = (await readFile(join(root, 'dist', 'renderer', 'app.js'), 'utf8')).split('\n');
    const lineNumber = bundle.findIndex((each) => each.includes('return await call();'));
    assert.ok(lineNumber > 0);
    await app.protocol('Debugger.enable');
    const { breakpointId } = await app.protocol('Debugger.setBreakpointByUrl', { urlRegex: 'renderer/app\\.js$', lineNumber });
    const paused = app.event('Debugger.paused');
    return async () => {
      const { callFrames } = await paused;
      const expression = `{ const real = app; app = { ...real, ${call}: () => { app = real; return Promise.reject(new Error('refused on purpose')); } }; }`;
      await app.protocol('Debugger.evaluateOnCallFrame', { callFrameId: callFrames[0].callFrameId, expression });
      await app.protocol('Debugger.removeBreakpoint', { breakpointId });
      await app.protocol('Debugger.resume');
    };
  }

  for (const call of ['more', 'endRide'] as const) {
    test(`a refused ${call} can be tried again, and the ride goes on`, async (t) => {
      // The last step of the stop, with too little time left for the ride to take on more.
      const state = at('japanese', 'hiragana-a', allStops(packs.japanese)[0]!.steps.length - 1, { change: { days: withToday({ status: 'partial', secondsLeft: 80 }) } });
      const { app, data } = await ride(t, { state });
      await ready(app);
      const refused = await refuse(app, call);
      await answer(app, 'japanese');
      await ready(app, 'right');
      // The key is not done with until the page runs on.
      const pressed = app.key('Enter');
      await refused();
      await pressed;
      await ready(app, 'failed');
      assert.match(await text(app, '#msg'), /The ride didn’t go on\./);
      assert.equal(await focused(app), 'Try Again');
      assert.equal(await app.js(phase('riding')), true);
      await app.key('Enter');
      await app.wait(phase('arrived'), 15_000);
      assert.equal((await saved(data)).days[TODAY]!.status, 'done');
    });
  }
});

describe('interruptions', () => {
  const state = () => at('japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'recognise'));
  const seconds = async (app: Driver) => {
    await app.wait(`document.querySelector('[role=timer] b')?.textContent !== ''`);
    const [m, s] = (await text(app, '[role=timer] b')).split(':').map(Number);
    return m! * 60 + s!;
  };

  /** A day with this much of its ride left, far enough from a whole one that the two cannot be confused. */
  const LEFT = 200;

  async function relaunch(t: TestContext, boot: string) {
    const data = await mkdtemp(join(tmpdir(), 'fl-ui-'));
    const partly = { ...state(), days: withToday({ status: 'partial', secondsLeft: LEFT }) };
    const first = await ride(t, { data, state: partly, env: { LINGO_EXPRESS_BOOT: '1000000' } });
    await ready(first.app);
    // Some of the time is spent before the answer, which writes down what is left.
    await first.app.wait(`document.querySelector('[role=timer] b').textContent <= '3:16'`, 10_000);
    const { key } = await screen(first.app);
    await answer(first.app, 'japanese');
    await ready(first.app, 'right');
    await after(first.app, key);
    const left = await seconds(first.app);
    const next = await screen(first.app);
    await first.app.close();
    const again = await start(t, { data, env: { LINGO_EXPRESS_BOOT: boot } });
    // Registered after the app's own closing, and so run after it.
    t.after(() => rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
    return { app: again.app, data, next, left };
  }

  test('a restart resumes at the same step with the time that was left', async (t) => {
    const { app, next, left } = await relaunch(t, '90000000');
    await depart(app);
    assert.equal((await screen(app)).key, next.key);
    const now = await seconds(app);
    // What was written down is at most a few seconds behind what was last seen, and never a fresh clock.
    assert.ok(now <= LEFT - 4 && now <= left + 6 && now >= left - 10, `${now} seconds left, after ${left}`);
  });

  test('ended from Task Manager, the day is over and the PC stays open', async (t) => {
    const { app, data } = await relaunch(t, '1000000');
    await app.wait(phase('free'));
    assert.equal((await saved(data)).days[TODAY]!.status, 'left-early');
    assert.equal((await log(data)).match(/ locking\n/g)?.length, 1);
  });

  test('a reload lands on the same step', async (t) => {
    const { app } = await ride(t, { state: state() });
    await ready(app);
    const { key } = await screen(app);
    await app.js(`window.before = true; location.reload()`);
    await app.wait(`!window.before && ${UI}?.dataset.ready !== undefined`, 10_000);
    assert.equal((await screen(app)).key, key);
    await answer(app, 'japanese');
    await ready(app, 'right');
    assert.deepEqual(app.errors, []);
  });

  test('left alone, the ride says it is waiting', async (t) => {
    const { app } = await ride(t, { state: state(), env: { LINGO_EXPRESS_SPEED: '50' } });
    await app.wait(`document.querySelector('[role=timer] span')?.textContent === 'Waiting for you'`, 10_000);
    const left = await seconds(app);
    await sleep(1000);
    assert.equal(await seconds(app), left);
  });

  test('double clicks and mashed keys count once', async (t) => {
    const first = stepAt('japanese', 'hiragana-a', 'recognise');
    const { app, data } = await ride(t, { state: state() });
    await ready(app);
    const s = await screen(app);
    const wrong = await app.js<string>(`[...document.querySelectorAll('.choice')].find((b) => b.querySelector('strong').textContent !== 'a').dataset.key`);
    await app.click(`.choice[data-key="${wrong}"]`, 2);
    for (const key of ['1', '2', '3', '4', 'Enter', '1']) await app.key(key);
    await ready(app, 'wrong');
    for (const key of ['1', '2', '3', '4']) await app.key(key);
    assert.equal((await screen(app)).key, s.key);
    // A double press of Continue does not answer what comes next.
    await app.click('#next');
    for (const key of ['Enter', 'Enter', ' ', '1', '2']) await app.key(key);
    await after(app, s.key);
    await sleep(500);
    assert.equal((await screen(app)).state, 'asking');
    assert.equal((await progress(data)).step, first + 1);
    assert.deepEqual(app.errors, []);
  });
});

describe('a new word', () => {
  const controls = (app: Driver) => app.js<string[]>(`[...document.querySelectorAll('#win button')].map((each) => each.textContent)`);
  /** The lines of the sign that do not fit it, and whether it or its button reaches out of the window. */
  const spilling = (app: Driver) => app.js<string[]>(`(() => {
    const win = document.getElementById('win').getBoundingClientRect();
    const out = [...document.querySelectorAll('#face .big, #face .rd, #msg h1, #msg p')].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent);
    for (const el of document.querySelectorAll('.sign, #next')) {
      const box = el.getBoundingClientRect();
      if (box.top < win.top || box.bottom > win.bottom || box.left < win.left || box.right > win.right) out.push(el.className);
    }
    return out;
  })()`);

  test('stands on the sign with its meaning on the strip and one button', async (t) => {
    const { app } = await ride(t, { state: at('japanese', 'hiragana-small-tsu', 0, { fresh: true }) });
    await ready(app, 'intro');
    // A character is told by its sound.
    assert.deepEqual(await plate(app), ['っ', '', '“tsu”']);
    assert.equal(await app.js(`document.querySelector('#face .big').lang`), 'ja');
    assert.deepEqual(await controls(app), [en.lesson.gotIt]);
    assert.equal(await focused(app), en.lesson.gotIt);

    await app.key(' ');
    await ready(app, 'intro', introducing('がっこう'));
    assert.deepEqual(await plate(app), ['がっこう', 'gakkou', 'school']);
    assert.equal(await text(app, '#msg p'), '');
    // Beside it there is only the small speaker, which has no text.
    assert.deepEqual((await controls(app)).filter(Boolean), [en.lesson.gotIt]);
    // What is read out, the course's word marked as such.
    await app.wait(`document.getElementById('say').textContent === ${JSON.stringify(`${en.lesson.newItem.word}. がっこう. gakkou. school`)}`);
    assert.equal(await app.js(`document.querySelector('#say [lang=ja]')?.textContent`), 'がっこう');
    await assertSound(app);

    // Nothing of it stays behind the question.
    for (const word of ['きって', 'ざっし']) {
      await app.key('Enter');
      await ready(app, 'intro', introducing(word));
    }
    await app.key('Enter');
    await ready(app);
    assert.deepEqual(await plate(app), ['きって', '', en.choice.whatMeans]);
    assert.ok(!(await labels(app)).includes(en.lesson.gotIt));
    assert.deepEqual(app.errors, []);
  });

  test('that is read as it is written is shown once', async (t) => {
    const { app } = await ride(t, { state: at('spanish', 'vowels', 3, { fresh: true }) });
    await ready(app, 'intro');
    const sol = packs.spanish.items.sol!;
    for (let i = 0; i < 3 && !(await app.js(introducing('sol'))); i++) {
      await app.key('Enter');
      await app.wait(`${UI}.dataset.ready === undefined`);
      await ready(app, 'intro');
    }
    assert.deepEqual(await plate(app), ['sol', '', sol.meaning]);
    await app.wait(`document.getElementById('say').textContent.endsWith('. sol. ${sol.meaning}')`);
  });

  for (const [ui, words] of [['en', en], ['tr', tr]] as const) {
    test(`of several words fits its sign at every size, in ${ui}`, async (t) => {
      const state = at('spanish', 'names', 4, { fresh: true });
      const { app } = await start(t, { state: ui === 'tr' ? inTurkish(state) : state, size: [760, 760] });
      const item = (ui === 'tr' ? turkish.spanish : packs.spanish).items['¿cómo te llamas?']!;
      await app.wait(phase('due'));
      await app.js(`document.querySelector('.go button').click()`);
      await ready(app, 'intro');
      for (let i = 0; i < 3 && !(await app.js(introducing(item.text))); i++) {
        await app.key('Enter');
        await app.wait(`${UI}.dataset.ready === undefined`);
        await ready(app, 'intro');
      }
      assert.deepEqual(await plate(app), [item.text, item.reading, item.meaning]);
      assert.deepEqual(await controls(app), [words.lesson.gotIt]);
      for (const [width, height] of [[760, 760], ...SIZES, [1100, 620]] as const) {
        await resize(app, width, height);
        assert.deepEqual(await spilling(app), [], `${width}x${height}`);
        await assertSound(app);
      }
    });
  }

  test('and a question have no other sign behind them', async (t) => {
    const { app } = await ride(t, { state: at('japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'meaning') - 1, { fresh: true }) });
    /** The words that the canvas paints in a few hundred milliseconds: those of the line's signs. */
    const painted = () => app.js<string[]>(`new Promise((done) => {
      const seen = new Set(), pen = CanvasRenderingContext2D.prototype, real = pen.fillText;
      pen.fillText = function (words, ...at) {
        seen.add(words);
        return real.call(this, words, ...at);
      };
      setTimeout(() => {
        pen.fillText = real;
        done([...seen]);
      }, 300);
    })`);
    await ready(app, 'intro');
    assert.deepEqual(await painted(), []);
    await app.key('Enter');
    await ready(app);
    assert.deepEqual(await painted(), []);
  });

  test('with a word of wide letters is set smaller until it fits, after a resize too', async (t) => {
    const packsDir = await mkdtemp(join(tmpdir(), 'fl-packs-'));
    t.after(() => rm(packsDir, { recursive: true, force: true }));
    await cp(join(root, 'packs', 'spanish'), join(packsDir, 'spanish'), { recursive: true });
    const file = join(packsDir, 'spanish', 'items.json');
    const wide = 'mammmmmmmmmmmmmm';
    await writeFile(file, (await readFile(file, 'utf8')).replace(/"text": ?"sol"/, `"text":"${wide}"`));
    const { app } = await ride(t, { state: at('spanish', 'vowels', stepAt('spanish', 'vowels', 'meaning') + 3), size: [1440, 860], env: { LINGO_EXPRESS_PACKS: packsDir } });
    await ready(app, 'asking', introducing(wide));
    const size = () => app.js<number>(`parseFloat(getComputedStyle(document.querySelector('#face .big')).fontSize)`);
    const large = await size();
    for (const [width, height] of [[1440, 860], [760, 760], [1920, 1080]] as const) {
      await resize(app, width, height);
      await app.wait(`(() => { const b = document.querySelector('#face .big'); return b.scrollWidth <= b.clientWidth; })()`, 3000);
      assert.deepEqual(await spilling(app), [], `${width}x${height}`);
      if (width === 760) assert.ok((await size()) < large, 'smaller in the narrow window');
      // Grown again where there is room again.
      if (width === 1920) assert.ok((await size()) >= large);
    }
    assert.deepEqual(app.errors, []);
  });
});

describe('the window', () => {
  test('is as wide as the screen, with nothing but the progress and the time under it', async (t) => {
    const { app } = await ride(t, { state: at('japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'recognise')), size: [1440, 860] });
    await ready(app);
    await sleep(600);
    const { width, height, below, dash } = await app.js<{ width: number; height: number; below: string; dash: boolean }>(`(() => {
      const win = document.getElementById('win').getBoundingClientRect();
      const under = [...document.querySelectorAll('#prog *')].filter((el) => el.childElementCount === 0).map((el) => el.textContent).join('');
      return { width: win.width / innerWidth, height: win.height / innerHeight, below: under, dash: getComputedStyle(document.querySelector('.side')).visibility !== 'hidden' };
    })()`);
    assert.ok(width > 0.94 && height > 0.84, `${width} x ${height}`);
    assert.match(below, /^\d:\d\d$/);
    assert.equal(dash, false, 'no sidebar');
  });

  test('is there at once for those who ask for less motion', async (t) => {
    const { app } = await ride(t, { state: at('japanese', 'hiragana-small-tsu', 0, { fresh: true }), reducedMotion: true });
    await ready(app, 'intro');
    await app.key('Enter');
    await ready(app, 'intro', introducing('がっこう'));
    assert.equal(await app.js(`Math.round(new DOMMatrix(getComputedStyle(document.querySelector('.stage')).transform).e)`), 0);
    assert.equal(await app.js(`getComputedStyle(document.querySelector('.stage')).opacity`), '1');
  });
});

test('a listening question says the word and shows it only once it is answered', async (t) => {
  const { app } = await ride(t, { state: at('japanese', 'ni-iku', stepAt('japanese', 'ni-iku', 'listen')) });
  const voiced = await app.js<boolean>(`speechSynthesis.getVoices().some((voice) => voice.localService && voice.lang.startsWith('ja'))`);
  await ready(app);
  await sleep(1000);
  const { item, type } = await screen(app);
  const { text: written, say = written, meaning } = packs.japanese.items[item]!;
  assert.equal(type, 'listen');
  // Without a voice for the language the meaning is asked instead.
  assert.equal(await text(app, '#msg h1'), voiced ? 'What do you hear?' : 'Which word is it?');
  assert.deepEqual(await app.js(`window.spoken.map(([text]) => text)`), voiced ? [say] : []);
  if (voiced) {
    assert.equal(await text(app, '#face'), '');
    await app.click('.heard .hear');
    assert.deepEqual(await app.js(`window.spoken.map(([text]) => text)`), [say, say]);
  }
  await answer(app, 'japanese', false);
  await ready(app, 'wrong');
  if (voiced) assert.deepEqual([await text(app, '#face .big'), await text(app, '#msg h1'), await text(app, '#msg p')], [written, `You heard ${written}`, meaning]);
  assert.deepEqual(app.errors, []);
});

test('with the sounds off, a listening question asks for the word by its meaning', async (t) => {
  const state = at('japanese', 'ni-iku', stepAt('japanese', 'ni-iku', 'listen'));
  state.settings.sounds = false;
  const { app } = await ride(t, { state });
  await ready(app);
  const { item } = await screen(app);
  assert.deepEqual([await text(app, '#msg h1'), await text(app, '#face .big')], ['Which word is it?', packs.japanese.items[item]!.meaning]);
  await answer(app, 'japanese');
  await ready(app, 'right');
});

test('a word is said aloud when it is shown and after its answer, never while it is asked', async (t) => {
  const { app } = await ride(t, { state: at('japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'meaning')) });
  // The voices are Windows's own, and a computer may have none for this language.
  const voiced = await app.js<boolean>(`speechSynthesis.getVoices().some((voice) => voice.localService && voice.lang.startsWith('ja'))`);
  const said = () => app.js<string[]>(`window.spoken.map(([text]) => text)`);
  await ready(app);
  await sleep(1000);
  const { item } = await screen(app);
  assert.deepEqual([await said(), await app.js(`document.querySelectorAll('.hear').length`)], [[], 0]);
  await answer(app, 'japanese', false);
  await ready(app, 'wrong');
  await sleep(700);
  assert.deepEqual(await said(), voiced ? [item] : []);
  if (voiced) {
    await app.click('.hear');
    assert.deepEqual(await said(), [item, item]);
    // Enter moves on after it, and does not say it once more.
    await app.key('Enter');
    await ready(app);
    assert.deepEqual([await said(), await app.js(`document.querySelectorAll('.hear').length`)], [[item, item], 0]);
  }
  assert.deepEqual(app.errors, []);
});
