// Today, the welcome and the shell around them, in the real app started by tools/drive.ts.
import { before, describe, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { markKnown } from '../src/engine/reviews.ts';
import { newState } from '../src/engine/schedule.ts';
import type { AppState } from '../src/shared/types.ts';
import { launch, type Driver } from '../tools/drive.ts';

const root = join(import.meta.dirname, '..');
/** A Wednesday morning. */
const NOW = '2027-01-06T09:00:00';
const TODAY = '2027-01-06';
const SIZES: [number, number][] = [[760, 760], [1440, 860], [1920, 1080]];

before(() => void execFileSync(process.execPath, [join(root, 'build.mjs')], { cwd: root, stdio: 'inherit' }));

// State

/** Three stops done, rides on two days of this week. */
function learner(change: Partial<AppState> = {}, line = 'japanese'): AppState {
  const at = new Date('2027-01-05T09:00:00');
  const known = line === 'japanese' ? ['あ', 'い', 'う', 'え', 'お', 'あお', 'いえ'] : [];
  return {
    ...newState(line),
    firstRunDone: true,
    days: { '2027-01-04': { status: 'done' }, '2027-01-05': { status: 'done' } },
    lines: { [line]: { cards: Object.fromEntries(known.map((id) => [id, markKnown(at)])), stop: 1, step: 0, rides: 8, placed: false } },
    ...change,
  };
}

const withToday = (record: AppState['days'][string]) => ({ ...learner().days, [TODAY]: record });

interface Start { state?: AppState; size?: [number, number]; reducedMotion?: boolean; args?: string[] }

async function start(t: TestContext, o: Start = {}) {
  const data = await mkdtemp(join(tmpdir(), 'fl-ui-'));
  if (o.state) await writeFile(join(data, 'state.json'), JSON.stringify(o.state));
  let app: Driver | undefined;
  t.after(async () => {
    await app?.close();
    await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  app = await launch({ data, size: o.size, reducedMotion: o.reducedMotion, args: o.args, env: { FORCELANGUAGE_NOW: NOW } });
  return { app, data };
}

const log = (data: string) => readFile(join(data, 'main.log'), 'utf8').catch(() => '');

async function logged(data: string, line: RegExp, ms = 10_000) {
  for (const end = Date.now() + ms; ; await sleep(100)) {
    if (line.test(await log(data))) return;
    if (Date.now() > end) assert.fail(`no ${line} in the log:\n${await log(data)}`);
  }
}

const saved = async (data: string) => JSON.parse(await readFile(join(data, 'state.json'), 'utf8')) as AppState;

// The page

const phase = (name: string) => `document.documentElement.dataset.phase === '${name}'`;
const text = (app: Driver, selector: string) => app.js<string>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`);
const focused = (app: Driver) => app.js<string>(`(document.activeElement === document.body ? 'BODY' : document.activeElement.textContent.trim())`);
const labels = (app: Driver) => app.js<string[]>(`[...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim())`);

/** Presses Tab until the focused control reads like this. */
async function tabTo(app: Driver, label: RegExp) {
  for (let presses = 0; presses < 30; presses++) {
    if (label.test(await focused(app))) return;
    await app.key('Tab');
  }
  assert.fail(`Tab does not reach ${label}`);
}

async function choose(app: Driver, label: RegExp) {
  await tabTo(app, label);
  await app.key('Enter');
}

const heading = (app: Driver, wanted: string) => app.wait(`document.querySelector('h1')?.textContent === ${JSON.stringify(wanted)}`);

/** Text under 4.5:1 against what is behind it. */
const POOR_CONTRAST = `(() => {
  const parse = (css) => css.match(/[\\d.]+/g).map(Number);
  const light = ([r, g, b]) => [r, g, b].map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const behind = (el) => {
    for (; el; el = el.parentElement) {
      const colour = parse(getComputedStyle(el).backgroundColor);
      if ((colour[3] ?? 1) > 0.5) return colour;
    }
    return [237, 242, 238];
  };
  const poor = [];
  for (const el of document.querySelectorAll('body *')) {
    const words = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
    const style = getComputedStyle(el);
    if (!words || !el.getClientRects().length || style.visibility === 'hidden' || el.closest('.sr')) continue;
    const [a, b] = [light(parse(style.color)), light(behind(el))];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 4.5) poor.push(words + ' ' + ratio.toFixed(2));
  }
  return poor;
})()`;

/** Everything that reaches past the side of the window, or makes something scroll sideways. */
const SIDEWAYS = `(() => {
  const wide = [...document.querySelectorAll('html, body, #dash, .side, .page, .cols, .unit, .head')]
    .filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className || el.tagName);
  const out = [...document.querySelectorAll('button, h1, h2, p, li, .tk, .hero')]
    .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > innerWidth + 1).map((el) => el.textContent.slice(0, 40));
  return [...wide, ...out];
})()`;

async function assertSound(app: Driver) {
  assert.deepEqual(await app.js(SIDEWAYS), []);
  assert.deepEqual(await app.js(POOR_CONTRAST), []);
  assert.deepEqual(app.errors, []);
}

describe('the welcome', () => {
  test('goes to Today by keyboard alone', async (t) => {
    const { app, data } = await start(t);
    await app.wait(phase('welcome'));
    await heading(app, 'Choose Your Line');
    assert.notEqual(await focused(app), 'BODY');
    // The arrows move between the lines.
    await app.key('ArrowDown');
    await app.wait(`document.querySelector('[role=radio][aria-checked=true]').textContent.includes('Spanish Line')`);
    await app.key('ArrowUp');
    await app.wait(`document.querySelector('[role=radio][aria-checked=true]').textContent.includes('Japanese Line')`);
    await choose(app, /^Continue$/);

    await heading(app, 'How Long Is a Ride?');
    await tabTo(app, /^5678910$/);
    await app.key('ArrowRight');
    await app.wait(`document.querySelector('[role=slider]').getAttribute('aria-valuenow') === '8'`);
    await choose(app, /^Continue$/);

    await heading(app, 'Do you know some already?');
    await choose(app, /^Start From the Beginning$/);

    await heading(app, 'Skips and Emergencies');
    assert.match(await text(app, '.page'), /This is a commitment tool, not security\. Ctrl\+Alt\+Del always works\./);
    await choose(app, /^Continue$/);

    await heading(app, 'Before You Go');
    assert.equal(await app.js(`document.querySelector('[role=switch]').getAttribute('aria-checked')`), 'false');
    await choose(app, /^Finish$/);

    await app.wait(phase('free'));
    await app.wait(`/^Next stop:/.test(document.querySelector('h1').textContent)`);
    await sleep(400);
    assert.notEqual(await focused(app), 'BODY');
    const state = await saved(data);
    assert.deepEqual([state.firstRunDone, state.line, state.settings.minutes, state.settings.startWithWindows], [true, 'japanese', 8, false]);
    assert.deepEqual(app.errors, []);
  });

  test('checks what is known with a station sign and four tickets', async (t) => {
    const { app, data } = await start(t);
    await heading(app, 'Choose Your Line');
    await choose(app, /^Continue$/);
    await heading(app, 'How Long Is a Ride?');
    await choose(app, /^Continue$/);
    await choose(app, /^Check What I Know$/);
    await app.wait(`document.querySelectorAll('.choice').length >= 2`);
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
    await heading(app, 'Next stop: か');
    await logged(data, / locked\n/);
    assert.equal(await text(app, '.head p'), 'Your PC opens after a seven-minute ride.');
    assert.equal(await focused(app), 'Depart');
    assert.equal(await app.js(`document.querySelectorAll('.week > span').length`), 7);
    assert.equal(await app.js(`document.querySelectorAll('.week .did').length`), 2);
    assert.match(await text(app, '.pass'), /Commuter pass, Japanese Line/);
    assert.match(await text(app, '.skips'), /2 skips left/);
    assert.equal(await app.js(`document.querySelectorAll('.unit li').length`), 10);
    assert.equal(await text(app, '.unit li.next b'), 'か');
    assert.equal(await app.js(`document.querySelector('.unit li.next b').lang`), 'ja');
    assert.match(await text(app, '.page'), /Emergency\? Ctrl\+Alt\+Del always works, even mid-ride\./);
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
    await heading(app, 'Next stop: か');

    // The other pages can be read, and focus goes with the page.
    await app.click('[data-page=map]');
    await heading(app, 'Line Map');
    assert.equal(await focused(app), 'Line Map');
    assert.match(await text(app, '.page'), /This course hasn’t been checked by a fluent speaker yet\./);
    await app.click('[data-page=words]');
    await heading(app, 'Words');
    await app.click('[data-page=today]');
    await heading(app, 'Next stop: か');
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
    await app.wait(phase('free'), 8000);
    await logged(data, /PC opened/);
    assert.deepEqual((await saved(data)).skipDays, [TODAY]);
    await app.wait(`/1 skip left/.test(document.querySelector('.skips')?.textContent)`);
    assert.equal(await app.js(`document.querySelectorAll('.holes i.gone').length`), 1);
    assert.equal(await app.js(`document.querySelectorAll('.week .skipped').length`), 1);
    const shown = await labels(app);
    assert.ok(shown.includes('Close') && shown.includes('Depart') && !shown.includes('Skip Today'), shown.join());
    assert.notEqual(await focused(app), 'BODY');
    assert.deepEqual(app.errors, []);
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
    await app.wait(`/Spanish Line/.test(document.querySelector('.pass')?.textContent)`);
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

  for (const size of SIZES) {
    for (const line of ['japanese', 'spanish']) {
      test(`fits ${size.join('x')} on the ${line} line, locked`, async (t) => {
        const { app } = await start(t, { state: learner({}, line), size, reducedMotion: true });
        await app.wait(phase('due'));
        await sleep(300);
        await assertSound(app);
      });
    }
  }
});

describe('a ride', () => {
  test('Depart starts it, a reload lands in it again, and it arrives when the time is up', async (t) => {
    const state = learner({ days: withToday({ status: 'partial', secondsLeft: 8 }) });
    state.lines.japanese = { ...state.lines.japanese!, cards: {}, stop: 0, step: 18 };
    const { app, data } = await start(t, { state });
    await app.wait(phase('due'));
    await choose(app, /^Depart$/);
    await app.wait(phase('riding'));
    await app.wait(`document.querySelector('[role=timer] b')?.textContent !== ''`);
    assert.equal(await text(app, '.stops .step[aria-current]'), 'Read');
    assert.match(await text(app, '.placeholder'), /ends when the time is up/);
    assert.ok(!(await labels(app)).includes('End Ride'));
    assert.notEqual(await focused(app), 'BODY');

    await app.js(`window.before = true; location.reload()`);
    await app.wait(`!window.before && ${phase('riding')}`);
    await app.wait(`document.querySelector('[role=timer] b') !== null`);

    // Both questions answered, so the stop is reached.
    await app.js(`app.startRide().then(async ({ steps, pack }) => { for (const s of steps) await app.answer(s.key, pack.items[s.item].reading) })`);
    for (let i = 0; i < 40 && !(await app.js(phase('arrived'))); i++) {
      await app.key('Shift');
      await sleep(500);
    }
    await app.wait(phase('arrived'));
    await heading(app, 'You’re here: あ');
    await app.wait(`/or it opens in \\d+/.test(document.querySelector('.go')?.textContent)`);
    assert.equal(await focused(app), 'Open My PC');
    assert.equal(await app.js(`document.querySelectorAll('.got .tk.punched').length`), 2);
    assert.match(await text(app, '.page'), /Today’s Tickets/);
    assert.ok(!(await labels(app)).includes('Ride Again'));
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
    await heading(app, 'Right on time.');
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
    await app.wait(`document.querySelector('.placeholder button') !== null`);
    await sleep(800);
    assert.deepEqual(app.errors, []);
    await choose(app, /^End Ride$/);
    await app.wait(phase('arrived'), 10_000);
    await heading(app, 'Ride over.');
    assert.ok((await labels(app)).includes('Ride Again'));
    assert.ok(!(await labels(app)).includes('Open My PC'));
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

  test('tells main of input at most once a second', async (t) => {
    const { app } = await start(t, { state: learner() });
    await app.wait(phase('due'));
    // The bridge cannot be replaced, so the page says how often it has called.
    const count = () => app.js<number>(`Number(document.documentElement.dataset.activity ?? 0)`);
    const before = await count();
    for (let i = 0; i < 10; i++) await app.key('Shift');
    assert.ok((await count()) - before <= 1);
    await sleep(1100);
    await app.key('Shift');
    assert.ok((await count()) - before >= 1);
  });

  test('does not draw while the window is hidden, and goes on beating', async (t) => {
    const { app } = await start(t, { state: learner({ days: withToday({ status: 'done' }) }), args: ['--background'] });
    await app.wait(phase('free'));
    await app.wait(`document.documentElement.dataset.drawing === 'false'`);
  });
});
