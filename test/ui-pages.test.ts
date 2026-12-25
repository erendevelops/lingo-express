// The Line Map, Words and Settings, in the real app started by tools/drive.ts.
import { describe, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { markKnown } from '../src/engine/reviews.ts';
import type { AppState, CardState } from '../src/shared/types.ts';
import type { Driver } from '../tools/drive.ts';
import { readPack } from '../src/engine/pack.ts';
import { packCredits } from '../tools/credits.ts';
import { assertSound, focused, heading, learner, log, phase, root, saved, SIZES, start, TODAY, withToday } from './ui-common.ts';

const LINES = ['japanese', 'spanish', 'english'];
const UNCHECKED = /This course hasn’t been checked by a fluent speaker yet\./;

/** A card of this strength. */
function card(strength: 1 | 2 | 3): CardState {
  const known = markKnown(new Date('2027-01-05T09:00:00'));
  return { ...known, data: { ...(known.data as object), stability: [1, 10, 40][strength - 1] } };
}

const CARDS: Record<string, Record<string, CardState>> = {
  japanese: { 'あ': card(3), 'い': card(1), 'う': card(2), 'あお': card(2), 'いえ': card(3), 'いい': card(1) },
  spanish: { 'año': card(1), casa: card(2), 'buenos días': card(3), 'adiós': card(2) },
};

/** Nothing due, with words met on both lines. */
function free(line = 'japanese', change: Partial<AppState> = {}): AppState {
  const progress = (id: string) => ({ cards: CARDS[id]!, stop: id === 'japanese' ? 1 : 2, step: 0, rides: 8, placed: false });
  return learner({ line, days: withToday({ status: 'done' }), lines: { japanese: progress('japanese'), spanish: progress('spanish') }, ...change }, line);
}

/** Opens a page of the dashboard and lets its parts arrive. */
async function visit(app: Driver, page: 'today' | 'map' | 'words' | 'settings') {
  await app.click(`[data-page=${page}]`);
  await app.wait(`document.querySelector('[data-page=${page}]').getAttribute('aria-current') === 'page'`);
  await sleep(500);
}

async function open(app: Driver, page: 'map' | 'words' | 'settings') {
  await app.wait(`document.documentElement.dataset.phase !== undefined`);
  await visit(app, page);
}

const count = (app: Driver, selector: string) => app.js<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const read = (app: Driver, selector: string) => app.js<string>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`);
const attribute = (app: Driver, selector: string, name: string) =>
  app.js<string | null>(`document.querySelector(${JSON.stringify(selector)}).getAttribute(${JSON.stringify(name)})`);

/** Labels, unit names and stops that lie on one another, and unit names that the track runs through. */
const CLASHES = `(() => {
  const boxes = [];
  const add = (el, what, grow = 0) => {
    const b = el.getBoundingClientRect();
    boxes.push({ what, el, left: b.left - grow, right: b.right + grow, top: b.top - grow, bottom: b.bottom + grow });
  };
  for (const el of document.querySelectorAll('.map h2')) add(el, 'name ' + el.textContent);
  for (const stop of document.querySelectorAll('.mstop')) {
    add(stop.querySelector('.label'), 'label ' + stop.dataset.stop);
    // The circle that is drawn, not the larger area that takes a click.
    const b = stop.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
    boxes.push({ what: 'stop ' + stop.dataset.stop, el: stop, left: x - 12, right: x + 12, top: y - 12, bottom: y + 12 });
  }
  const clash = [];
  const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++)
      if (hit(boxes[i], boxes[j]) && !boxes[i].el.contains(boxes[j].el)) clash.push(boxes[i].what + ' on ' + boxes[j].what);
  const track = document.querySelector('.map .track'), map = document.querySelector('.map').getBoundingClientRect();
  for (let at = 0; at <= track.getTotalLength(); at += 4) {
    const p = track.getPointAtLength(at), x = map.left + p.x, y = map.top + p.y;
    for (const b of boxes) {
      if (b.what.startsWith('stop')) continue;
      if (x > b.left - 8 && x < b.right + 8 && y > b.top - 8 && y < b.bottom + 8) clash.push('track through ' + b.what);
    }
    if (x < map.left || x > map.right) clash.push('track leaves the map at ' + Math.round(p.x));
  }
  return [...new Set(clash)];
})()`;

/** The stops of each row, in the order of the course, as places across the map. */
const ROWS = `(() => {
  const rows = [];
  for (const stop of document.querySelectorAll('.mstop')) {
    const top = parseFloat(stop.style.top);
    if (rows.at(-1)?.top !== top) rows.push({ top, at: [] });
    rows.at(-1).at.push(stop.getBoundingClientRect().left);
  }
  return rows.map((row) => row.at);
})()`;

describe('the Line Map', () => {
  for (const size of SIZES) {
    for (const line of LINES) {
      test(`lays out every stop of the ${line} line at ${size.join('x')} with nothing on anything else`, async (t) => {
        const { app } = await start(t, { state: free(line), size, reducedMotion: true });
        await open(app, 'map');
        assert.equal(await count(app, '.mstop'), { japanese: 48, spanish: 22, english: 24 }[line]);
        // The map says in the language of the interface what each stop teaches.
        assert.equal(await count(app, '.map [lang]'), 0);
        assert.doesNotMatch(await read(app, '.map'), /[\u3040-\u30ff\u4e00-\u9fff]/);
        assert.deepEqual(await app.js(CLASHES), []);
        const rows = await app.js<number[][]>(ROWS);
        const longest = rows.reduce((a, b) => (b.length > a.length ? b : a));
        for (const [i, row] of rows.entries()) {
          assert.ok(row.length <= 8, `${row.length} stops in a row`);
          // Every row is read from left to right, and its stops stand in the same columns.
          assert.deepEqual(row, [...row].sort((a, b) => a - b), `row ${i}`);
          row.forEach((x, n) => assert.ok(Math.abs(x - longest[n]!) < 1, `row ${i}, stop ${n}`));
        }
        await assertSound(app);
      });
    }
  }

  test('picks a stop by mouse and by the arrow keys, with one Tab stop, and keeps it in view', async (t) => {
    const { app } = await start(t, { state: learner(), size: [760, 760] });
    await app.wait(phase('due'));
    await visit(app, 'map');
    await heading(app, 'Japanese Line');
    assert.match(await read(app, '.page'), UNCHECKED);
    // Only what is built is promised.
    assert.equal(await read(app, '.head p'), '48 stops ready, more to come. Pick a stop to see what it teaches.');

    // The current stop is picked first.
    const picked = () => app.js<string>(`document.querySelector('.mstop[aria-pressed=true]').dataset.stop`);
    assert.equal(await picked(), '1');
    assert.match(await read(app, '.info'), /かka.*こko.*The K row.*You are here\. 5 letters and 6 words\./);
    // On the map the stop says what it teaches, and the signs are at its foot.
    assert.equal(await read(app, '.mstop[data-stop="1"] .label'), 'The K row');
    assert.equal(await count(app, '.info [lang=ja]'), 5);
    assert.equal(await count(app, '.mstop[tabindex="0"]'), 1);

    await app.click('.mstop[data-stop="2"]');
    await app.wait(`/The S row/.test(document.querySelector('.info').textContent)`);
    assert.doesNotMatch(await read(app, '.info'), /You are here|Passed/);

    await app.key('ArrowRight');
    assert.equal(await picked(), '3');
    assert.match(await read(app, '.info'), /The T row/);
    await app.key('ArrowDown');
    assert.equal(await picked(), '4');
    await app.key('ArrowLeft');
    await app.key('ArrowUp');
    assert.equal(await picked(), '2');
    assert.equal(await app.js(`document.activeElement.dataset.stop`), '2');
    assert.equal(await count(app, '.mstop[tabindex="0"]'), 1);

    const visible = `(() => {
      const stop = document.activeElement.getBoundingClientRect(), info = document.querySelector('.info').getBoundingClientRect();
      const page = document.querySelector('.page').getBoundingClientRect();
      return stop.top >= page.top - 1 && stop.bottom <= info.top + 1 && info.bottom <= innerHeight + 1;
    })()`;
    await app.key('End');
    assert.equal(await picked(), '47');
    assert.match(await read(app, '.info'), /ましょう.*Doing things together/);
    await app.wait(visible);
    await app.key('ArrowRight');
    assert.equal(await picked(), '47', 'the end of the line');
    await app.key('Home');
    assert.equal(await picked(), '0');
    assert.match(await read(app, '.info'), /The five vowels.*Passed\. /);
    await app.wait(visible);
    // One Tab leaves the map.
    await app.key('Tab');
    assert.notEqual(await app.js(`document.activeElement.className.includes('mstop')`), true);
    assert.deepEqual(app.errors, []);
  });
});

/** Whether this element is on the page and clear of the sign that stands over the foot of it. */
const inView = (selector: string) => `(() => {
  const stop = document.querySelector('${selector}').getBoundingClientRect(), info = document.querySelector('.info').getBoundingClientRect();
  const page = document.querySelector('.page').getBoundingClientRect();
  return stop.top >= page.top - 1 && stop.bottom <= info.top + 1;
})()`;

/** A Spanish Line like the real one but for its names, which are as long as a pack might make them. */
async function longNames(t: TestContext) {
  const packs = await mkdtemp(join(tmpdir(), 'fl-packs-'));
  t.after(() => rm(packs, { recursive: true, force: true }));
  const real = join(root, 'packs', 'spanish');
  const made = join(packs, 'spanish');
  await mkdir(join(made, 'units'), { recursive: true });
  const json = async (name: string) => JSON.parse(await readFile(join(real, name), 'utf8'));
  const manifest = await json('pack.json');
  manifest.comingLater = [];
  manifest.units = ['first-words'];
  const unit = await json('units/first-words.json');
  unit.name = 'The very first words that anybody arriving in an unfamiliar town would want to have ready';
  unit.stops.forEach((stop: { name: string; title: string }, i: number) => {
    stop.name = i % 2 ? `Greetings and farewells at the railway station ${i}` : `Extraordinarilyunbrokenlylongstopname${i}`;
    stop.title = 'Everything there is to say to the person behind the ticket window';
  });
  await writeFile(join(made, 'pack.json'), JSON.stringify(manifest));
  await writeFile(join(made, 'units', 'first-words.json'), JSON.stringify(unit));
  const taught = new Set(unit.stops.flatMap((stop: { items: string[] }) => stop.items));
  await writeFile(join(made, 'items.json'), JSON.stringify((await json('items.json')).filter((item: { id: string }) => taught.has(item.id))));
  return packs;
}

describe('the Line Map, further', () => {
  test('a window that changes size places the map again without an error', async (t) => {
    const { app } = await start(t, { state: free(), reducedMotion: true });
    await open(app, 'map');
    await app.js(`window.seen = []; addEventListener('error', (event) => seen.push(event.message))`);
    for (const width of [760, 1200, 800, 1440]) {
      const before = await app.js<string>(`document.querySelector('.map .track').getAttribute('d')`);
      await app.protocol('Emulation.setDeviceMetricsOverride', { width, height: 860, deviceScaleFactor: 1, mobile: false });
      await app.wait(`document.querySelector('.map .track').getAttribute('d') !== ${JSON.stringify(before)}`);
      await sleep(200);
      assert.deepEqual(await app.js(CLASHES), [], String(width));
    }
    assert.deepEqual(await app.js(`window.seen`), []);
    assert.deepEqual(app.errors, []);
  });

  /** A learner at the last stop that is built, far down the line. */
  const late = () => {
    const state = learner();
    state.lines.japanese!.stop = 47;
    return state;
  };

  // At 760 high the last built stop is still above the sign, so a lower window is tried as well.
  for (const height of [760, 600]) {
    test(`opens with the current stop in view, far down the line, at 760x${height}`, async (t) => {
      const { app } = await start(t, { state: late(), size: [760, height], reducedMotion: true });
      await app.wait(phase('due'));
      await visit(app, 'map');
      assert.equal(await app.js(`document.querySelector('.mstop.next').dataset.stop`), '47');
      await app.wait(inView('.mstop.next'));
    });
  }

  test('a stop that Tab reaches behind the sign is brought clear of it', async (t) => {
    const { app } = await start(t, { state: late(), size: [760, 600], reducedMotion: true });
    await app.wait(phase('due'));
    await visit(app, 'map');
    // Scrolled until the current stop, which nothing has picked, stands behind the sign.
    await app.js(`(() => {
      const page = document.querySelector('.page'), stop = document.querySelector('.mstop.next');
      stop.style.scrollMarginBottom = '';
      page.scrollTop += stop.getBoundingClientRect().top - document.querySelector('.info').getBoundingClientRect().top - 10;
      document.querySelector('[data-page=settings]').focus();
    })()`);
    assert.equal(await app.js(inView('.mstop.next')), false, 'it starts behind the sign');
    for (let presses = 0; presses < 10 && !(await app.js(`document.activeElement.classList.contains('mstop')`)); presses++) await app.key('Tab');
    await app.wait(inView('.mstop.next'));
  });

  for (const size of SIZES) {
    test(`holds long names at ${size.join('x')}`, async (t) => {
      const packs = await longNames(t);
      const { app } = await start(t, { state: free('spanish'), size, reducedMotion: true, env: { LINGO_EXPRESS_PACKS: packs } });
      await open(app, 'map');
      assert.match(await read(app, '.map h2'), /unfamiliar town/);
      assert.equal(await read(app, '.head p'), '5 stops ready. Pick a stop to see what it teaches.');
      assert.deepEqual(await app.js(CLASHES), []);
      assert.deepEqual(await app.js(`(() => {
        const page = document.querySelector('.page').getBoundingClientRect();
        return [...document.querySelectorAll('.map h2, .mstop .label, .info .nm, .info strong')]
          .filter((el) => { const b = el.getBoundingClientRect(); return b.left < page.left - 1 || b.right > page.right + 1 || el.scrollWidth > el.clientWidth + 1; })
          .map((el) => el.textContent);
      })()`), []);
      // The sign's words keep the greater part of it, whatever the stop is called.
      assert.ok(await app.js<number>(`document.querySelector('.info > div').offsetWidth / document.querySelector('.info').offsetWidth`) > 0.45);
      await app.wait(inView('.mstop.next'));
      await assertSound(app);
    });
  }
});

const rows = (app: Driver) => app.js<string[]>(`[...document.querySelectorAll('.words .word b')].map((each) => each.textContent)`);
/** Chooses a tab, and waits for its slider: until then the label is light over a tab not yet dark. */
const pickTab = async (app: Driver, name: string) => {
  await app.js(`[...document.querySelectorAll('.tabs button')].find((each) => each.textContent === ${JSON.stringify(name)}).click()`);
  await app.wait(`[...document.querySelectorAll('.tabs button.there')].some((each) => each.textContent === ${JSON.stringify(name)})`);
};
/** Types into the search field in place of what is there. */
async function search(app: Driver, query: string) {
  await app.js(`(() => { const q = document.getElementById('q'); q.focus(); q.select(); })()`);
  if (query) await app.type(query);
  else await app.key('Backspace');
}

describe('Words', () => {
  test('a new learner is told where the words will come from, and shown the way there', async (t) => {
    const { app } = await start(t, { state: learner({ lines: {} }) });
    await open(app, 'words');
    assert.equal(await read(app, '.none p'), 'Your words will appear here after your first ride.');
    assert.equal(await count(app, '.none .blank[aria-hidden]'), 1);
    assert.equal(await count(app, '#q, .tabs, .words'), 0);
    await assertSound(app);
    await app.js(`document.querySelector('.none button').focus()`);
    assert.equal(await focused(app), 'Go to Today');
    await app.key('Enter');
    await app.wait(`document.querySelector('[data-page=today]').getAttribute('aria-current') === 'page'`);
    assert.notEqual(await focused(app), 'BODY');
    assert.deepEqual(app.errors, []);
  });

  test('the dark tab is filled only once the slider has got there', async (t) => {
    const { app } = await start(t, { state: free() });
    await open(app, 'words');
    const fill = `getComputedStyle(document.querySelector('.tabs button[aria-pressed=true]')).backgroundColor`;
    assert.equal(await app.js(`(() => { document.querySelectorAll('.tabs button')[1].click(); return ${fill}; })()`), 'rgba(0, 0, 0, 0)');
    await app.wait(`${fill} !== 'rgba(0, 0, 0, 0)'`);
    assert.equal(await count(app, '.tabs button.there'), 1);
    await assertSound(app);
  });

  test('rows come in one after another only for the first twelve', async (t) => {
    const state = free();
    const items = Object.values((await readPack(join(root, 'packs', 'japanese'))).items).filter((item) => item.kind !== 'character').slice(0, 30).map((item) => item.id);
    state.lines.japanese!.cards = Object.fromEntries(['あ', ...items].map((id) => [id, card(2)]));
    const { app } = await start(t, { state });
    await open(app, 'words');
    const delays = await app.js<number[]>(`(() => {
      const delays = [], later = window.setTimeout.bind(window);
      window.setTimeout = (fn, ms) => (delays.push(ms), later(fn, ms));
      document.querySelector('.tabs button').click();
      window.setTimeout = later;
      return delays;
    })()`);
    assert.ok(delays.length >= 30, String(delays.length));
    assert.equal(Math.max(...delays), 12 * 28);
  });

  test('a course without letters has no tabs', async (t) => {
    const { app } = await start(t, { state: free('spanish') });
    await open(app, 'words');
    assert.equal((await rows(app)).length, 4);
    assert.equal(await count(app, '.tabs'), 0);
    await assertSound(app);
    assert.deepEqual(app.errors, []);
  });

  test('letters and words have a tab each, search looks in the one shown, and markup is only text', async (t) => {
    const { app } = await start(t, { state: free() });
    await open(app, 'words');
    assert.deepEqual(await rows(app), ['あお', 'いえ', 'いい']);
    assert.equal(await read(app, '.words .columns [role=columnheader]'), 'Word');
    assert.match(await read(app, '.words .word:last-child'), /いい.*Learning/);
    await pickTab(app, 'Letters');
    assert.deepEqual(await rows(app), ['あ', 'い', 'う']);
    assert.equal(await read(app, '.words .columns [role=columnheader]'), 'Letter');
    assert.match(await read(app, '.words .word'), /あ.*a.*the sound a.*Strong/);
    await search(app, 'good');
    assert.match(await read(app, '.none'), /No letters match “good”\./);
    await pickTab(app, 'Words');
    assert.deepEqual(await rows(app), ['いい'], 'by meaning');
    await search(app, 'AO');
    assert.deepEqual(await rows(app), ['あお'], 'by reading');
    await search(app, 'いえ');
    assert.deepEqual(await rows(app), ['いえ'], 'by text');

    const before = await count(app, '.page *');
    await search(app, '<b>x');
    assert.deepEqual(await rows(app), []);
    assert.match(await read(app, '.none'), /No words match “<b>x”\./);
    assert.equal(await count(app, '.none .blank'), 1);
    assert.equal(await count(app, '.none b'), 0);
    assert.ok((await count(app, '.page *')) <= before, 'nothing was added');
    await assertSound(app);
    await app.click('.none button');
    assert.equal((await rows(app)).length, 3);
    assert.equal(await app.js(`document.activeElement.id`), 'q');
    assert.equal(await app.js(`document.getElementById('q').value`), '');
    assert.deepEqual(app.errors, []);
  });

  test('a tab with no words says so and leads back', async (t) => {
    const state = free();
    state.lines.japanese!.cards = { 'あ': card(1) };
    const { app } = await start(t, { state });
    await open(app, 'words');
    assert.match(await read(app, '.none'), /You haven’t met any words yet\.Show Letters/);
    await app.click('.none button');
    assert.deepEqual(await rows(app), ['あ']);
    assert.equal(await attribute(app, '.tabs button:last-child', 'aria-pressed'), 'true');
    assert.deepEqual(app.errors, []);
  });

  test('search ignores accents, and says how many it found once the typing stops', async (t) => {
    const { app } = await start(t, { state: free('spanish') });
    await open(app, 'words');
    await search(app, 'ano');
    assert.deepEqual(await rows(app), ['año']);
    await search(app, 'adios');
    assert.deepEqual(await rows(app), ['adiós']);
    await search(app, 'días');
    assert.deepEqual(await rows(app), ['buenos días']);
    await sleep(1200);
    // Three keys in one turn of the page, so that no clock can come between them.
    await app.js(`window.said = []; new MutationObserver(() => { const s = document.getElementById('say').textContent; if (s) window.said.push(s); })
      .observe(document.getElementById('say'), { childList: true });
      const q = document.getElementById('q');
      for (const value of ['a', 'an', 'ano']) { q.value = value; q.dispatchEvent(new Event('input')); }`);
    await app.wait(`window.said.length > 0`);
    await sleep(900);
    assert.deepEqual(await app.js(`window.said`), ['1 word']);
    assert.deepEqual(app.errors, []);
  });
});

const SOUNDS = '[role=switch][aria-label=Sounds]';
const STARTUP = '[role=switch][aria-label="Start with Windows"]';
const minutes = (app: Driver) => attribute(app, '.lever', 'aria-valuenow');

/** A data folder that several starts of the app can share, gone once they have all closed. */
async function overRestarts(t: TestContext) {
  const data = await mkdtemp(join(tmpdir(), 'fl-ui-'));
  const apps: Driver[] = [];
  // Registered before the first start, so that it closes the apps before it removes the folder.
  t.after(async () => {
    for (const app of apps) await app.close();
    await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  return async (state?: AppState) => {
    const { app } = await start(t, { data, state });
    apps.push(app);
    return { app, data };
  };
}

/** A drag of the lever from the middle of its travel to the number. */
async function pull(app: Driver, to: number) {
  await app.js(`document.querySelector('.lever').scrollIntoView({ block: 'center' })`);
  const at = (n: number) => app.js<[number, number]>(`(() => { const b = document.querySelector('.lever b[data-n="${n}"]').getBoundingClientRect(); return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)]; })()`);
  await app.drag([await at(7), await at(8), await at(to)]);
}

const savedWhen = async (data: string, wanted: (state: AppState) => boolean) => {
  for (let tries = 0; tries < 100; tries++, await sleep(100)) if (wanted(await saved(data).catch(() => undefined as never))) return;
  assert.fail(`not saved: ${JSON.stringify((await saved(data)).settings)} ${await log(data)}`);
};

describe('Settings', () => {
  test('the lever moves by drag, arrows, Home and End, and is kept over a restart', async (t) => {
    const boot = await overRestarts(t);
    const { app, data } = await boot(free());
    await open(app, 'settings');
    await app.js(`document.querySelector('.lever').focus()`);
    for (const [key, value] of [['End', '10'], ['ArrowLeft', '9'], ['Home', '5'], ['ArrowUp', '6'], ['ArrowRight', '7'], ['ArrowDown', '6']] as const) {
      await app.key(key);
      assert.equal(await minutes(app), value, key);
    }
    await savedWhen(data, (state) => state.settings.minutes === 6);
    await pull(app, 9);
    assert.equal(await minutes(app), '9');
    await savedWhen(data, (state) => state.settings.minutes === 9);
    // Another page and back shows what was saved, not what was there before.
    await visit(app, 'today');
    await visit(app, 'settings');
    assert.equal(await minutes(app), '9');
    assert.deepEqual(app.errors, []);
    await app.close();

    const { app: again } = await boot();
    await open(again, 'settings');
    assert.equal(await minutes(again), '9');
  });

  test('the switches are kept over a restart, and each says what it does', async (t) => {
    const boot = await overRestarts(t);
    const { app, data } = await boot(free());
    await open(app, 'settings');
    assert.match(await read(app, '.page'), /These are closed while your PC is locked\./);
    assert.match(await read(app, '.page'), /Starts Lingo Express when you sign in to Windows/);
    assert.match(await read(app, '.page'), /2 left this week/);
    assert.deepEqual([await attribute(app, SOUNDS, 'aria-checked'), await attribute(app, STARTUP, 'aria-checked')], ['true', 'false']);
    await app.click(SOUNDS);
    await app.js(`document.querySelector('${STARTUP}').focus()`);
    await app.key('Enter');
    await savedWhen(data, (state) => !state.settings.sounds && state.settings.startWithWindows);
    await visit(app, 'today');
    await visit(app, 'settings');
    assert.deepEqual([await attribute(app, SOUNDS, 'aria-checked'), await attribute(app, STARTUP, 'aria-checked')], ['false', 'true']);
    assert.deepEqual(app.errors, []);
    await app.close();

    const { app: again } = await boot();
    await open(again, 'settings');
    assert.deepEqual([await attribute(again, SOUNDS, 'aria-checked'), await attribute(again, STARTUP, 'aria-checked')], ['false', 'true']);
    assert.equal(await read(again, SOUNDS), 'Off');
  });

  /** Keeps the page's waits of half a second, so that the test says when the lever has come to rest. */
  const HOLD_RESTS = `(() => {
    const later = window.setTimeout.bind(window);
    window.rests = [];
    window.setTimeout = (fn, ms) => ms === 500 ? -window.rests.push(fn) : later(fn, ms);
  })(); true`;
  const onDisk = async (data: string) => (await saved(data)).settings.minutes;

  test('the lever is saved when it is let go, and not at every notch', async (t) => {
    const { app, data } = await start(t, { state: free() });
    await open(app, 'settings');
    await app.js(`(() => {
      const lever = document.querySelector('.lever');
      lever.scrollIntoView({ block: 'center' });
      window.pointer = (type, n) => {
        const b = lever.querySelector('b[data-n="' + n + '"]').getBoundingClientRect();
        lever.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2 }));
      };
      pointer('pointerdown', 8);
      pointer('pointermove', 9);
    })()`);
    assert.equal(await minutes(app), '9');
    await sleep(400);
    assert.equal(await onDisk(data), 7, 'still held');
    await app.js(`pointer('pointerup', 9)`);
    await savedWhen(data, (state) => state.settings.minutes === 9);
  });

  test('the lever moved by key is saved shortly after the last press, or on leaving it', async (t) => {
    const { app, data } = await start(t, { state: free() });
    await open(app, 'settings');
    await app.js(HOLD_RESTS);
    await app.js(`document.querySelector('.lever').focus()`);
    await app.key('ArrowRight');
    await app.key('ArrowRight');
    await sleep(400);
    assert.equal(await onDisk(data), 7, 'the wait is not over');
    await app.js(`window.rests.at(-1)(); true`);
    await savedWhen(data, (state) => state.settings.minutes === 9);
    await app.key('ArrowLeft');
    await app.key('Tab');
    await savedWhen(data, (state) => state.settings.minutes === 8);
    assert.deepEqual(app.errors, []);
  });

  test('a change that is saved after the page was left is shown when it is come back to', async (t) => {
    const { app, data } = await start(t, { state: free() });
    await open(app, 'settings');
    // All in one turn of the page, so that the answer cannot come in between.
    await app.js(`(() => {
      document.querySelector('${SOUNDS}').click();
      document.querySelector('[data-page=today]').click();
      document.querySelector('[data-page=settings]').click();
      document.querySelector('[data-page=settings]').focus();
    })()`);
    await savedWhen(data, (state) => !state.settings.sounds);
    await app.wait(`document.querySelector('${SOUNDS}').getAttribute('aria-checked') === 'false'`);
    assert.equal(await focused(app), 'Settings', 'the focus stays where it was');
    assert.deepEqual(app.errors, []);
  });

  test('each On and Off stands level with its switch', async (t) => {
    const { app } = await start(t, { state: free(), reducedMotion: true });
    await open(app, 'settings');
    const apart = await app.js<number[]>(`[...document.querySelectorAll('.sw')].map((sw) => {
      const middle = (el) => { const b = el.getBoundingClientRect(); return b.top + b.height / 2; };
      return Math.abs(middle(sw.querySelector('.tx')) - middle(sw.querySelector('.kn')));
    })`);
    assert.equal(apart.length, 2);
    assert.ok(apart.every((each) => each <= 2), String(apart));
  });

  test('a change refused because the PC locked says that, not that saving failed', async () => {
    Object.assign(globalThis, { window: {} });
    const { notKept } = await import('../src/renderer/bridge.ts');
    const locked = new Error("Error invoking remote method 'setSettings': Error: This waits until the ride is over");
    assert.equal(notKept(locked), 'Your PC has locked, so that stays as it was. Settings open again after your ride.');
    assert.match(notKept(new Error("Error invoking remote method 'setSettings': Error: The setting could not be saved")), /couldn’t be saved/);
  });

  test('when saving fails the control goes back, and the page says so', async (t) => {
    const { app, data } = await start(t, { state: free() });
    await open(app, 'settings');
    // A folder where the next save wants to write its file.
    await mkdir(join(data, 'state.tmp.json'));
    await app.click(SOUNDS);
    await app.wait(`/couldn’t be saved/.test(document.querySelector('.page').textContent)`);
    await app.wait(`document.querySelector('${SOUNDS}').getAttribute('aria-checked') === 'true'`);
    await app.js(`document.querySelector('.lever').focus()`);
    await app.key('End');
    await app.wait(`document.querySelector('.lever').getAttribute('aria-valuenow') === '7'`);
    assert.equal((await saved(data)).settings.sounds, true);
    await assertSound(app);
    await rm(join(data, 'state.tmp.json'), { recursive: true });
    await app.click(SOUNDS);
    await savedWhen(data, (state) => !state.settings.sounds);
    await app.wait(`!/couldn’t be saved/.test(document.querySelector('.page').textContent)`);
  });

  test('shows each pack’s sources and licence as text, with no link to open', async (t) => {
    const { app } = await start(t, { state: free() });
    await open(app, 'settings');
    // Every course that the app is built with, however many there are.
    const names = await app.js<string[]>(`[...document.querySelectorAll('.credit h3')].map((each) => each.textContent)`);
    assert.deepEqual(names, (await packCredits(join(root, 'packs'))).map((each) => each.name));
    const [japanese, spanish] = [names.indexOf('Japanese Line'), names.indexOf('Spanish Line')];
    assert.match(await read(app, '.credits'), /CC BY-SA 4\.0.*CC BY-NC-SA 4\.0/s);
    const show = async (n: number, what: string) => {
      await app.js(`[...document.querySelectorAll('.credit')[${n}].querySelectorAll('button')].find((b) => b.textContent === '${what}').click()`);
      return read(app, `.credit:nth-of-type(${n + 1}) .paper:not([hidden])`);
    };
    const sources = await show(japanese, 'Sources');
    assert.match(sources, /KanjiVG.*http:\/\/kanjivg\.tagaini\.net/s);
    assert.match(sources, /Ulrich Apel/);
    assert.match(await show(japanese, 'Licence'), /Creative Commons Attribution-ShareAlike 4\.0.*https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\//s);
    assert.match(await show(spanish, 'Licence'), /NonCommercial/);
    assert.equal(await count(app, 'a'), 0);
    await sleep(300);
    await assertSound(app);
  });

  test('a pack without a licence or sources is not given one', async (t) => {
    const packs = await mkdtemp(join(tmpdir(), 'fl-packs-'));
    t.after(() => rm(packs, { recursive: true, force: true }));
    await mkdir(join(packs, 'bare'));
    await writeFile(join(packs, 'bare', 'pack.json'), JSON.stringify({ lineName: 'Bare Line', license: 'Unknown' }));
    assert.deepEqual(await packCredits(packs), [{ name: 'Bare Line', license: 'Unknown', sources: null, text: null }]);
  });
});

describe('changing the line', () => {
  test('re-themes each page and keeps each line’s progress', async (t) => {
    const { app, data } = await start(t, { state: free() });
    await open(app, 'map');
    const change = async (to: number, scenery: string) => {
      await app.click('.linebtn');
      await app.click(`.menu button:nth-child(${to})`);
      await app.wait(`document.documentElement.dataset.scenery === '${scenery}'`);
      await sleep(600);
    };
    const here = () => app.js<string>(`document.querySelector('.mstop.next .label').textContent`);
    const colour = () => app.js<string>(`getComputedStyle(document.querySelector('.map .gone')).stroke`);
    assert.deepEqual([await here(), await colour()], ['The K row', 'rgb(246, 185, 10)']);
    await change(2, 'olives');
    await heading(app, 'Spanish Line');
    assert.deepEqual([await here(), await colour()], ['Greetings', 'rgb(255, 138, 92)']);
    await visit(app, 'words');
    assert.deepEqual((await rows(app)).sort(), ['adiós', 'año', 'buenos días', 'casa']);
    await visit(app, 'settings');
    await change(1, 'paddies');
    await heading(app, 'Settings');
    await visit(app, 'words');
    assert.equal((await rows(app)).length, 3);
    await visit(app, 'map');
    assert.equal(await here(), 'The K row');
    const state = await saved(data);
    assert.deepEqual([state.lines.japanese!.stop, state.lines.spanish!.stop, Object.keys(state.lines.spanish!.cards).length], [1, 2, 4]);
    assert.deepEqual(state.days[TODAY], { status: 'done' });
    assert.deepEqual(app.errors, []);
  });
});

describe('every page', () => {
  for (const size of SIZES) {
    for (const line of LINES) {
      test(`fits ${size.join('x')} on the ${line} line`, async (t) => {
        const { app } = await start(t, { state: free(line), size, reducedMotion: true });
        for (const page of ['map', 'words', 'settings'] as const) {
          await open(app, page);
          await assertSound(app);
          assert.equal(await focused(app) === 'BODY', false, page);
        }
      });
    }
  }
});
