// Each exercise of a ride: what it shows, how it is answered and what it says.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Step } from '../src/shared/types.ts';
import { assertSound, choose, focused, text } from './ui-common.ts';
import { packs, type Line, stepAt, at, UI, screen, ready, after, ride, introducing, plate, strokePoints, hint, write, type, answer, progress } from './ride-common.ts';

describe('a wrong answer shows the right answer on the strip that asked, and stays', () => {
  const cases: [string, Line, string, Step['type'], RegExp[]][] = [
    ['recognise', 'japanese', 'hiragana-a', 'recognise', [/^It sounds like “a”“O” is お, with a separate short dash/]],
    ['meaning', 'japanese', 'hiragana-a', 'meaning', [/^It means “blue”$/]],
    ['recall', 'japanese', 'hiragana-a', 'recall', [/^“house” is いえ$/]],
    ['build', 'japanese', 'hiragana-a', 'build', [/^“blue” is あお$/]],
    ['read', 'japanese', 'hiragana-a', 'read', [/^It sounds like “ie”$/]],
    ['written read', 'spanish', 'vowels', 'read', [/^It’s written “casa”$/]],
    ['order', 'spanish', 'hola', 'order', [/^It goes “buenos días”/]],
  ];
  for (const [what, line, stopId, kind, says] of cases) {
    test(what, async (t) => {
      const { app, data } = await ride(t, { state: at(line, stopId, stepAt(line, stopId, kind)) });
      await ready(app);
      const before = await screen(app);
      const asked = await text(app, '#msg');
      await answer(app, line, false);
      await ready(app, 'wrong');
      for (const each of says) assert.match(await text(app, '#msg'), each);
      assert.notEqual(await text(app, '#msg'), asked);
      assert.equal(await focused(app), 'Continue');
      // What could be picked has made way for it.
      assert.equal(await app.js(`document.querySelectorAll('#sill > *').length`), 1);
      assert.equal(await app.js(`document.querySelector('.sign.no #msg .said svg') !== null`), true);
      await app.wait(`document.getElementById('say').textContent.includes(document.querySelector('#msg h1').textContent)`);
      await sleep(3500);
      assert.equal((await screen(app)).key, before.key);
      await assertSound(app);
      assert.equal((await progress(data, line)).cards[before.item]!.lastCorrect, false);
      await app.key(' ');
      await after(app, before.key);
    });
  }

  test('an answer cut short is told the reading once, and what the word means', async (t) => {
    const { app } = await ride(t, { state: at('japanese', 'hiragana-a', stepAt('japanese', 'hiragana-a', 'read')) });
    await ready(app);
    await type(app, 'i');
    await app.key('Enter');
    await ready(app, 'wrong');
    assert.equal(await text(app, '#msg'), 'It sounds like “ie”');
    assert.equal(await text(app, '#face .rd'), 'house');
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
    ['japanese', 'hiragana-a', 'recall'],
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
      // Said, and not shown: the tick and the colour show it.
      assert.equal(await app.js(`document.querySelector('.sign.ok #msg .sr').textContent`), 'Correct. ');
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
    await ready(app, 'intro', introducing('がっこう'));
    for (let i = 0; i < 10; i++) {
      await down(true);
      await sleep(60);
    }
    await app.protocol('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });
    await sleep(500);
    assert.equal((await screen(app)).state, 'intro');
    assert.equal(await app.js(introducing('がっこう')), true);
  });
});

describe('introductions', () => {
  test('a small tsu is explained by its note before its first word', async (t) => {
    const { app } = await ride(t, { state: at('japanese', 'hiragana-small-tsu', 0, { fresh: true }) });
    await ready(app, 'intro');
    assert.match(await text(app, '#msg'), /^“tsu”A small っ is silent\. It doubles the sound that comes after it\.$/);
    assert.equal((await plate(app))[0], 'っ');
    assert.equal(await focused(app), 'Got It');
    await assertSound(app);
    await app.key('Enter');
    await ready(app, 'intro', introducing('がっこう'));
    assert.deepEqual(await plate(app), ['がっこう', 'gakkou', 'school']);
    // The words of the stop are met before the first of them is asked, and the last one met is another.
    for (const word of ['きって', 'ざっし']) {
      await app.key('Enter');
      await ready(app, 'intro', introducing(word));
    }
    await app.key('Enter');
    await ready(app);
    assert.equal((await screen(app)).item, 'きって');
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
    assert.match(await text(app, '#msg'), /^Correct\. あ “a”$/);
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
    assert.match(await text(app, '#msg'), /“ie”$/);
  });

  test('accents and spaces are accepted, with a box for each letter', async (t) => {
    const { app } = await ride(t, { state: at('spanish', 'hola', stepAt('spanish', 'hola', 'read')) });
    await ready(app);
    assert.equal(await text(app, '#face .big'), 'good morning');
    assert.equal(await app.js(`document.querySelectorAll('.cells i').length`), 'buenos días'.length + 2);
    await type(app, 'buenos días');
    await app.key('Enter');
    await ready(app, 'right');
    assert.equal(await app.js(`document.querySelectorAll('.cells i.full').length`), 11);
  });

  test('an answer without its accents is right, and shows them', async (t) => {
    const { app } = await ride(t, { state: at('spanish', 'hola', stepAt('spanish', 'hola', 'read')) });
    await ready(app);
    await type(app, 'buenos dias');
    await app.key('Enter');
    await ready(app, 'right');
    assert.match(await text(app, '#msg h1'), /buenos días/);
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
