// The lessons and the full ride, in the real app started by tools/drive.ts.
import { describe, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { allStops, readPack } from '../src/engine/pack.ts';
import { markKnown } from '../src/engine/reviews.ts';
import type { AppState, Pack, Step } from '../src/shared/types.ts';
import type { Driver } from '../tools/drive.ts';
import { assertSound, choose, focused, learner, log, phase, root, saved, start, text, TODAY, withToday, type Start } from './ui-common.ts';

const packs = { japanese: await readPack(join(root, 'packs', 'japanese')), spanish: await readPack(join(root, 'packs', 'spanish')) };
type Line = keyof typeof packs;
const stopIndex = (line: Line, id: string) => allStops(packs[line]).findIndex((stop) => stop.id === id);
const stepAt = (line: Line, id: string, type: Step['type']) => allStops(packs[line])[stopIndex(line, id)]!.steps.findIndex((step) => step.type === type);

/** A learner at this step of a stop, who has met what came before it (and, unless `fresh`, the stop's own items). */
function at(line: Line, stopId: string, step: number, o: { fresh?: boolean; change?: Partial<AppState> } = {}): AppState {
  const stop = stopIndex(line, stopId);
  const known = allStops(packs[line]).slice(0, o.fresh ? stop : stop + 1).flatMap((each) => each.items);
  const askable = new Set(allStops(packs[line]).flatMap((each) => each.steps.map((s) => s.item)));
  const cards = Object.fromEntries(known.filter((id) => askable.has(id)).map((id) => [id, markKnown(new Date('2027-01-05T09:00:00'))]));
  return learner({ lines: { [line]: { cards, stop, step, rides: 3, placed: false } }, ...o.change }, line);
}

const UI = `document.getElementById('ui')`;
interface Screen { type: string; state: string; item: string; key: string }
const screen = (app: Driver) => app.js<Screen>(`({ ...${UI}.dataset })`);
/** A new screen takes no input for a moment, so that a double press cannot answer it. */
const ready = (app: Driver, state = 'asking', more = 'true', ms = 15_000) =>
  app.wait(`${UI}.dataset.ready !== undefined && ${UI}.dataset.state === '${state}' && (${more})`, ms);
const after = (app: Driver, key: string) => app.wait(`${UI}.dataset.key !== ${JSON.stringify(key)} && ${UI}.dataset.ready !== undefined`, 15_000);

async function depart(app: Driver) {
  await app.wait(phase('due'));
  await choose(app, /^Depart$/);
  await app.wait(`${UI}.dataset.ready !== undefined`, 10_000);
}

async function ride(t: TestContext, o: Start) {
  const started = await start(t, o);
  await depart(started.app);
  return started;
}

const step = (line: Line, s: Screen): Step => {
  const [, id, place] = s.key.split(':');
  return allStops(packs[line])[stopIndex(line, id!)]!.steps[Number(place)]!;
};

/** Clicks the button among these that reads so, the first not yet used. */
async function press(app: Driver, selector: string, label: string) {
  await app.js(`(() => {
    document.querySelectorAll('[data-test]').forEach((el) => el.removeAttribute('data-test'));
    [...document.querySelectorAll(${JSON.stringify(selector)})].find((el) => el.textContent.replace(/^[1-9]/, '') === ${JSON.stringify(label)} && el.getAttribute('aria-pressed') !== 'true').dataset.test = '';
  })()`);
  await app.click('[data-test]');
}

/** Screen points of each stroke of a character on the glass, as it is drawn there. */
async function strokePoints(app: Driver, pack: Pack, item: string): Promise<[number, number][][]> {
  return app.js(`(() => {
    const box = document.getElementById('win').getBoundingClientRect();
    const size = Math.min(box.height * 0.92, box.width * 0.8);
    const x0 = box.x + (box.width - size) / 2, y0 = box.y + (box.height - size) / 2;
    return ${JSON.stringify(pack.strokes[pack.items[item]!.text])}.map((d) => {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      const length = path.getTotalLength();
      return Array.from({ length: 24 }, (_, i) => { const p = path.getPointAtLength((length * i) / 23); return [x0 + (p.x * size) / 109, y0 + (p.y * size) / 109]; });
    });
  })()`);
}

const hint = (app: Driver) => text(app, '#msg p');

/** Draws each stroke of the character with the pointer, waiting for the glass to ask for it. */
async function write(app: Driver, pack: Pack, item: string) {
  const strokes = await strokePoints(app, pack, item);
  for (const [n, points] of strokes.entries()) {
    await app.wait(`document.querySelector('#msg p').textContent.startsWith('Stroke ${n + 1} of ${strokes.length}.')`, 15_000);
    await app.drag(points);
  }
}

async function type(app: Driver, answer: string) {
  await app.js(`document.querySelector('.cells input').focus()`);
  await app.type(answer);
}

/** Answers the question on screen, rightly or wrongly. */
async function answer(app: Driver, line: Line, right = true) {
  const s = await screen(app);
  const pack = packs[line];
  const item = pack.items[s.item]!;
  if (s.type === 'recognise' || s.type === 'meaning') {
    const good = s.type === 'recognise' ? item.reading : item.meaning;
    const options = await app.js<string[]>(`[...document.querySelectorAll('.choice strong')].map((each) => each.textContent)`);
    await app.click(`.choice[data-key="${1 + options.findIndex((each) => (each === good) === right)}"]`);
  } else if (s.type === 'trace') {
    await write(app, pack, s.item);
  } else if (s.type === 'build') {
    const tiles = step(line, s).answer!;
    for (const tile of right ? tiles : [...tiles].reverse()) await press(app, '.tk.kana', tile);
  } else if (s.type === 'order') {
    const tiles = step(line, s).answer!;
    for (const tile of right ? tiles : [...tiles].reverse()) await press(app, '.tk.coupler', tile);
  } else {
    const good = step(line, s).ask === 'text' ? item.text : item.reading;
    await type(app, right ? good : 'zzz');
    await app.key('Enter');
  }
}

/** Goes through the screens until `done`, answering everything rightly. Says what it saw. */
async function rideOn(app: Driver, line: Line, done: () => Promise<boolean>) {
  const seen: Screen[] = [];
  const end = Date.now() + 150_000;
  while (!(await done())) {
    assert.ok(Date.now() < end, `still riding: ${JSON.stringify(await screen(app))} ${await text(app, '#msg')} ${app.errors.join()}`);
    const s = await screen(app);
    if (await app.js(`!(${UI}.dataset.ready !== undefined && ['intro', 'asking'].includes(${UI}.dataset.state))`)) {
      await sleep(100);
      continue;
    }
    seen.push(s);
    if (s.state === 'intro') {
      const shown = await text(app, '#msg');
      await app.key('Enter');
      await app.wait(`${UI}.dataset.state !== 'intro' || document.getElementById('msg').textContent !== ${JSON.stringify(shown)}`);
      continue;
    }
    await answer(app, line);
    if (s.type !== 'trace') await ready(app, 'right');
    else await app.wait(`${UI}.dataset.state === 'right' && ${UI}.dataset.ready !== undefined`, 15_000);
    // Enter moves on sooner than waiting does.
    await app.key('Enter');
    await app.wait(`${UI}.dataset.key !== ${JSON.stringify(s.key)} || document.documentElement.dataset.phase !== 'riding'`);
  }
  return seen;
}

const progress = async (data: string, line: Line = 'japanese') => (await saved(data)).lines[line]!;

describe('a whole ride', () => {
  test('a first Japanese ride answered rightly, strokes drawn by pointer, arrives with its stop done', async (t) => {
    // With 90 seconds, the ride takes no more steps once the stop is done, if it took at least one.
    const state = at('japanese', 'hiragana-a', 0, { fresh: true, change: { days: withToday({ status: 'partial', secondsLeft: 90 }) } });
    const { app, data } = await ride(t, { state });
    const seen = await rideOn(app, 'japanese', () => app.js(`document.documentElement.dataset.phase === 'arrived'`));
    assert.deepEqual([...new Set(seen.filter((s) => s.state === 'asking').map((s) => s.type))], ['trace', 'recognise', 'meaning', 'build', 'read']);
    assert.equal(seen.filter((s) => s.state === 'asking').length, 20);
    assert.ok(seen.some((s) => s.state === 'intro'));
    const line = await progress(data);
    assert.deepEqual([line.stop, line.step], [1, 0]);
    assert.ok(Object.values(line.cards).every((card) => card.lastCorrect));
    await app.wait(`/or it opens in \\d+/.test(document.querySelector('.go')?.textContent)`);
    assert.equal(await text(app, 'h1'), 'You’re here: あ');
    assert.equal(await focused(app), 'Open My PC');
    await assertSound(app);
  });

  test('the whole el · la stop, with “rojo” refusing to latch', async (t) => {
    const { app, data } = await ride(t, { state: at('spanish', 'el-la', 0, { fresh: true }) });
    let failed = false;
    await rideOn(app, 'spanish', async () => {
      const s = await screen(app);
      if (!failed && s.type === 'order' && s.item === 'la casa roja' && s.state === 'asking') {
        failed = true;
        await ready(app);
        for (const tile of ['la', 'casa', 'rojo']) await press(app, '.tk.coupler', tile);
        await app.wait(`document.querySelector('.car.no') !== null`);
        await ready(app, 'wrong');
        const said = await text(app, '#msg');
        assert.match(said, /It won’t latch\. It’s “la casa roja”\./);
        assert.match(said, /Casa is a “la” word, so “rojo” has to become “roja” to couple\. It’s back tomorrow\./);
        // The right carriages roll in where the wrong one was, and the screen stays.
        await app.wait(`[...document.querySelectorAll('.bay .car:not([inert]), .bay .car[data-right]')].map((each) => each.textContent).includes('roja')`);
        await sleep(3000);
        assert.equal((await screen(app)).key, s.key);
        await app.key('Enter');
        await after(app, s.key);
      }
      return (await progress(data, 'spanish')).stop === stopIndex('spanish', 'el-la') + 1;
    });
    assert.ok(failed);
    assert.equal((await progress(data, 'spanish')).cards['la casa roja']!.lastCorrect, false);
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

describe('a wrong answer shows its reason, the right answer and that it comes back, and stays', () => {
  const cases: [string, Line, string, Step['type'], RegExp[]][] = [
    ['recognise', 'japanese', 'hiragana-a', 'recognise', [/Not this stop\. あ is “a”\./]],
    ['meaning', 'japanese', 'hiragana-a', 'meaning', [/Not this stop\. あお is “blue”\./]],
    ['build', 'japanese', 'hiragana-a', 'build', [/Not quite\. “blue” is あお\./, /You set おあ\./, /The order is “あお”\./]],
    ['read', 'japanese', 'hiragana-a', 'read', [/Not quite\. いえ is “ie”, house\./, /You typed “zzz”\./]],
    ['written read', 'spanish', 'vowels', 'read', [/Not quite\. It’s “casa”\./, /You typed “zzz”\./, /It’s written “casa”\./]],
    ['order', 'spanish', 'hola', 'order', [/It won’t latch\. It’s “buenos días”\./]],
  ];
  for (const [what, line, stopId, kind, says] of cases) {
    test(what, async (t) => {
      const { app, data } = await ride(t, { state: at(line, stopId, stepAt(line, stopId, kind)) });
      await ready(app);
      const before = await screen(app);
      // The answer is not given away beforehand.
      assert.doesNotMatch(await text(app, '#msg'), /back tomorrow/);
      await answer(app, line, false);
      await ready(app, 'wrong');
      for (const each of [...says, /It’s back tomorrow\./]) assert.match(await text(app, '#msg'), each);
      assert.equal(await focused(app), 'Continue');
      assert.equal(await app.js(`document.querySelector('#msg .lamp.no svg') !== null`), true);
      await app.wait(`/back tomorrow/.test(document.getElementById('say').textContent)`);
      await sleep(3500);
      assert.equal((await screen(app)).key, before.key);
      await assertSound(app);
      assert.equal((await progress(data, line)).cards[before.item]!.lastCorrect, false);
      await app.key(' ');
      await after(app, before.key);
    });
  }

  test('a reading cut short is told the full spelling, and other mistakes are not', async (t) => {
    const { app } = await ride(t, { state: at('japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'read')) });
    await ready(app);
    await type(app, 'i');
    await app.key('Enter');
    await ready(app, 'wrong');
    assert.match(await text(app, '#msg'), /You typed “i”\. The full spelling is “ie”\. It’s back tomorrow\./);
    const { key } = await screen(app);
    await app.key('Enter');
    await after(app, key);
    await type(app, 'xx');
    await app.key('Enter');
    await ready(app, 'wrong');
    assert.doesNotMatch(await text(app, '#msg'), /full spelling/);
  });

  test('only the first wrong letter is marked, counted in what was typed', async (t) => {
    const { app } = await ride(t, { state: at('spanish', 'hola', stepAt('spanish', 'hola', 'read')) });
    await ready(app);
    await type(app, ' ¿Buenos xx');
    await app.key('Enter');
    await ready(app, 'wrong');
    assert.deepEqual(await app.js(`[...document.querySelectorAll('.cells i')].flatMap((each, i) => (each.classList.contains('wrong') ? [i] : []))`), [9]);
  });
});

describe('leaving a board while its flaps still turn', () => {
  test('leaves the right letters on them, not what they were turning through', async (t) => {
    const { app } = await ride(t, { state: at('japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'build')) });
    await ready(app);
    // Right after the right letters are asked of the flaps, and well before they have all turned.
    await app.js(`window.left = new Promise((resolve) => {
      const board = window.board = document.querySelector('.flapboard');
      let wrong = false;
      new MutationObserver((_, watch) => {
        if (board.classList.contains('no')) return void (wrong = true);
        if (!wrong) return;
        watch.disconnect();
        setTimeout(() => { document.getElementById('next').click(); resolve(); }, 100);
      }).observe(board, { attributes: true, attributeFilter: ['class'] });
    }); true`);
    await answer(app, 'japanese', false);
    await app.js(`window.left`);
    await app.wait(`!window.board.isConnected`);
    await sleep(600);
    const flaps = await app.js<[string, string[]][]>(`[...window.board.querySelectorAll('.flap')].map((flap) => [flap.getAttribute('aria-label').split(', ')[1], [...flap.children].map((leaf) => leaf.dataset.k)])`);
    assert.ok(flaps.length > 0);
    for (const [letter, leaves] of flaps) assert.deepEqual(leaves, [letter, letter, letter, letter]);
    assert.deepEqual(app.errors, []);
  });
});

describe('a right answer is announced as right', () => {
  const cases: [Line, string, Step['type']][] = [
    ['japanese', 'hiragana-a', 'build'],
    ['japanese', 'hiragana-a', 'read'],
    ['spanish', 'vowels', 'read'],
    ['spanish', 'hola', 'order'],
  ];
  for (const [line, stopId, kind] of cases) {
    test(`${line} ${kind}`, async (t) => {
      const { app } = await ride(t, { state: at(line, stopId, stepAt(line, stopId, kind)) });
      await ready(app);
      await answer(app, line);
      await ready(app, 'right');
      await app.wait(`/^Correct\\. /.test(document.getElementById('say').textContent)`);
      // Said, and not shown: the lamp and the colours show it.
      assert.equal(await app.js(`document.querySelector('#msg h1 .sr').textContent`), 'Correct. ');
    });
  }
});

describe('the word in the tunnel', () => {
  test('is never lit before the dark is behind it', async (t) => {
    const state = at('japanese', 'hiragana-ka', stepAt('japanese', 'hiragana-ka', 'read'), { fresh: true });
    const { app } = await ride(t, { state });
    // The introduction leaves the train standing at its sign.
    await ready(app, 'intro');
    await sleep(5000);
    // Looks at the canvas under the word's left edge in every frame in which the word can be seen.
    await app.js(`(() => {
      window.lit = { seen: 0, bright: 0 };
      const look = () => {
        const word = document.querySelector('.dark span');
        if (word && Number(getComputedStyle(word.parentElement).opacity) > 0.05) {
          const canvas = document.getElementById('scene');
          const box = word.getBoundingClientRect(), on = canvas.getBoundingClientRect();
          const scale = canvas.width / on.width;
          const [r, g, b] = canvas.getContext('2d').getImageData((box.left - on.left) * scale, (box.top + box.height / 2 - on.top) * scale, 1, 1).data;
          window.lit.seen++;
          if (r + g + b > 180) window.lit.bright++;
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    })()`);
    await app.key('Enter');
    await app.wait(`window.lit.seen > 30`, 10_000);
    assert.equal(await app.js(`window.lit.bright`), 0);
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

describe('a held key', () => {
  test('passes one screen and no more', async (t) => {
    const { app } = await ride(t, { state: at('japanese', 'hiragana-small-tsu', 0, { fresh: true }) });
    await ready(app, 'intro');
    const enter = { key: 'Enter', windowsVirtualKeyCode: 13 };
    const down = (autoRepeat: boolean) => app.protocol('Input.dispatchKeyEvent', { type: 'keyDown', ...enter, text: '\r', autoRepeat });
    await down(false);
    await ready(app, 'intro', `/きって/.test(document.getElementById('msg').textContent)`);
    for (let i = 0; i < 10; i++) {
      await down(true);
      await sleep(60);
    }
    await app.protocol('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });
    await sleep(500);
    assert.equal((await screen(app)).state, 'intro');
    assert.match(await text(app, '#msg'), /きって/);
  });
});

describe('introductions', () => {
  test('a small tsu is explained by its note before its first word', async (t) => {
    const { app } = await ride(t, { state: at('japanese', 'hiragana-small-tsu', 0, { fresh: true }) });
    await ready(app, 'intro');
    assert.match(await text(app, '#msg'), /Meet っ\..*A small っ is silent\. It doubles the sound that comes after it\./);
    assert.equal(await app.js(`document.getElementById('win').getAttribute('aria-label')`), 'A station sign reading っ');
    assert.equal(await focused(app), 'Continue');
    await assertSound(app);
    await app.key('Enter');
    await ready(app, 'intro', `/きって/.test(document.getElementById('msg').textContent)`);
    assert.match(await text(app, '#msg'), /It means stamp\./);
    await app.key('Enter');
    await ready(app);
    assert.equal(await app.js(`document.querySelectorAll('.choice').length`), 4);
  });
});

describe('tracing', () => {
  const state = () => at('japanese', 'hiragana-a', 0);

  test('a stroke that misses says what to do, and grades nothing', async (t) => {
    const { app, data } = await ride(t, { state: state() });
    await ready(app);
    const strokes = await strokePoints(app, packs.japanese, 'あ');
    const asked = () => app.wait(`document.querySelector('#msg p').textContent.startsWith('Stroke 1 of 3.')`, 15_000);
    await asked();
    await app.drag(strokes[0]!.slice(0, 5));
    await app.wait(`/A little longer/.test(document.querySelector('#msg p').textContent)`);
    await app.drag([...strokes[0]!].reverse());
    await app.wait(`/other direction/.test(document.querySelector('#msg p').textContent)`);
    // Twice missed, it is shown again.
    await asked();
    assert.equal((await screen(app)).state, 'asking');
    // A stroke ends where it leaves the glass.
    const box = await app.js<{ x: number; y: number }>(`document.getElementById('win').getBoundingClientRect().toJSON()`);
    await app.drag([strokes[0]![0]!, [box.x - 30, box.y - 30], ...strokes[0]!]);
    await app.wait(`/A little longer|Not quite/.test(document.querySelector('#msg p').textContent)`);
    await app.drag(strokes[0]!);
    await app.wait(`document.querySelector('#msg p').textContent.startsWith('Stroke 2 of 3.')`);
    assert.equal((await progress(data)).step, 0);
    assert.deepEqual(app.errors, []);
  });

  test('accuracy is the same in a small window', async (t) => {
    const { app } = await ride(t, { state: state(), size: [760, 760] });
    await ready(app);
    await write(app, packs.japanese, 'あ');
    await ready(app, 'right');
    assert.match(await text(app, '#msg'), /That’s あ, “a”\./);
    await assertSound(app);
  });

  test('can be skipped by keyboard, which grades nothing', async (t) => {
    const { app, data } = await ride(t, { state: state() });
    await ready(app);
    const before = (await progress(data)).cards['あ'];
    const { key } = await screen(app);
    await choose(app, /^Skip Tracing$/);
    await app.wait(`${UI}.dataset.state === 'skipped'`);
    assert.match(await hint(app), /Skipped\./);
    await after(app, key);
    assert.equal((await progress(data)).step, 1);
    assert.deepEqual((await progress(data)).cards['あ'], before);
    assert.notEqual(await focused(app), 'BODY');
    assert.deepEqual(app.errors, []);
  });
});

describe('typed answers', () => {
  test('boxes follow the input, and Enter while composing is left alone', async (t) => {
    const { app } = await ride(t, { state: at('japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'read')) });
    await ready(app);
    assert.equal(await app.js(`document.activeElement.matches('.cells input')`), true);
    assert.equal(await app.js(`document.querySelectorAll('.cells i').length`), 6);
    // Nothing typed is nothing to send.
    await app.key('Enter');
    await app.type('ie');
    assert.equal(await app.js(`[...document.querySelectorAll('.cells i')].map((each) => each.textContent).join('')`), 'ie');
    await app.js(`document.querySelector('.cells input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }))`);
    await sleep(300);
    assert.equal((await screen(app)).state, 'asking');
    await app.key('Enter');
    await ready(app, 'right');
    assert.match(await text(app, '#msg'), /“ie”\. It means house\./);
  });

  test('accents and spaces are accepted, with a box for each letter', async (t) => {
    const { app } = await ride(t, { state: at('spanish', 'hola', stepAt('spanish', 'hola', 'read')) });
    await ready(app);
    assert.equal(await text(app, '.dark'), 'good morning');
    assert.equal(await app.js(`document.querySelectorAll('.cells i').length`), 'buenos días'.length + 2);
    await type(app, 'buenos días');
    await app.key('Enter');
    await ready(app, 'right');
    assert.equal(await app.js(`document.querySelectorAll('.cells i.full').length`), 11);
  });

  test('an answer that does not get through is kept, and can be tried again', async (t) => {
    const { app, data } = await ride(t, { state: at('japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'read')) });
    await ready(app);
    // Main refuses a text this long, which is as near to a failure as a page can get.
    await app.js(`(() => { const input = document.querySelector('.cells input'); input.value = 'i'.repeat(300); input.focus(); })()`);
    await app.key('Enter');
    await ready(app, 'failed');
    assert.match(await text(app, '#msg'), /Your answer didn’t get through\./);
    assert.equal(await focused(app), 'Try Again');
    assert.equal(await app.js(`document.querySelector('.cells input').value.length`), 300);
    await app.key('Enter');
    await ready(app, 'failed');
    assert.equal((await progress(data)).step, stepAt('japanese', 'hiragana-a', 'read'));
  });
});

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
    assert.equal(await text(app, 'h1'), 'Right on time.');
    assert.deepEqual(await app.js(`window.shown.filter((each) => /^(right|wrong|failed)|get through/.test(each))`), []);
    const now = await progress(data);
    assert.deepEqual([now.step, now.cards], [before.step, before.cards]);
  });

  test('with a verdict on show arrives, and the answer stands', async (t) => {
    const place = stepAt('japanese', 'hiragana-a', 'recognise');
    const state = at('japanese', 'hiragana-a', place, { change: { days: withToday({ status: 'partial', secondsLeft: 24 }) } });
    const { app, data } = await ride(t, { state, env: { FORCELANGUAGE_SPEED: '4' } });
    await ready(app);
    const { item } = await screen(app);
    await answer(app, 'japanese', false);
    await ready(app, 'wrong');
    for (let i = 0; i < 60 && !(await app.js(phase('arrived'))); i++) {
      await app.key('Shift');
      await sleep(300);
    }
    await app.wait(phase('arrived'), 15_000);
    assert.equal(await text(app, 'h1'), 'Right on time.');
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
      // Half an answer, where there is such a thing.
      if (what === 'read') await type(app, 'i');
      if (what === 'build') await app.click('.tk.kana');
      if (what === 'order') await app.click('.tk.coupler');
      for (let i = 0; i < 60 && !(await app.js(phase('arrived'))); i++) {
        await app.key('Shift');
        await sleep(300);
      }
      await app.wait(phase('arrived'), 15_000);
      assert.equal(await text(app, 'h1'), 'Right on time.');
      assert.equal(await app.js(`document.querySelectorAll('#win *, #sill *').length`), 0);
      const now = await progress(data, line);
      assert.deepEqual([now.stop, now.step, now.cards], [before.stop, before.step, before.cards]);
      assert.equal((await saved(data)).days[TODAY]!.status, 'done');
      await sleep(1500);
      assert.deepEqual(app.errors, []);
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
    const first = await ride(t, { data, state: partly, env: { FORCELANGUAGE_BOOT: '1000000' } });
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
    const again = await start(t, { data, env: { FORCELANGUAGE_BOOT: boot } });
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
    const { app } = await ride(t, { state: state(), env: { FORCELANGUAGE_SPEED: '50' } });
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
    await app.click(`.choice[data-key="${wrong}"]`);
    await app.click(`.choice[data-key="${wrong}"]`);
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

describe('the sidebar', () => {
  test('shows runs of the steps, and never more than six', async (t) => {
    const { app } = await ride(t, { state: at('japanese', 'hiragana-a', 0) });
    assert.deepEqual(await app.js(`[...document.querySelectorAll('.step')].map((each) => each.textContent)`), ['Write', 'Recognise', 'Meaning', 'Build', 'Read', 'あ']);
    assert.equal(await text(app, '.step[aria-current]'), 'Write');
  });
});
