// The real app, started in development mode with its window off every screen. See tools/drive.ts.
import { before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { newState } from '../src/engine/schedule.ts';
import type { AppState } from '../src/shared/types.ts';
import { launch, startApp, within } from '../tools/drive.ts';

const root = join(import.meta.dirname, '..');

// `npm test` has built already, and a second build would pull the app from under the other files.
if (!process.env.LINGO_EXPRESS_BUILT) before(() => void execFileSync(process.execPath, [join(root, 'build.mjs')], { cwd: root, stdio: 'inherit' }));

/** What each test has to close, and then remove. */
const made = new WeakMap<TestContext, { closers: (() => unknown)[]; folders: string[] }>();

function cleanup(t: TestContext) {
  const known = made.get(t);
  if (known) return known;
  const closers: (() => unknown)[] = [];
  const folders: string[] = [];
  const mine = { closers, folders };
  made.set(t, mine);
  // One hook, because hooks run in the order they were added: every app is closed before any folder goes.
  t.after(async () => {
    for (const close of closers) await close();
    for (const dir of folders) await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  return mine;
}

/** A new data folder, set up and with today's ride still to take when `ready`. */
async function folder(t: TestContext, ready = false) {
  const data = await mkdtemp(join(tmpdir(), 'fl-electron-'));
  cleanup(t).folders.push(data);
  if (ready) await writeFile(join(data, 'state.json'), JSON.stringify({ ...newState('japanese'), firstRunDone: true }));
  return data;
}

/** Starts the app, to be closed when the test ends. */
async function start(t: TestContext, o: Parameters<typeof launch>[0]) {
  const driver = await launch(o);
  cleanup(t).closers.push(() => driver.close());
  return driver;
}

/** The same without a driver. */
function run(t: TestContext, o: Parameters<typeof startApp>[0]) {
  const child = startApp(o);
  const exited = once(child, 'exit');
  cleanup(t).closers.push(async () => {
    if (child.kill()) await within(exited, 'the app to end');
  });
  return { child, exited };
}

const log = (data: string) => readFile(join(data, 'main.log'), 'utf8').catch(() => '');

async function logged(data: string, line: RegExp, ms = 10_000): Promise<string> {
  for (const end = Date.now() + ms; ; await sleep(100)) {
    const text = await log(data);
    if (line.test(text)) return text;
    if (Date.now() > end) assert.fail(`no ${line} in the log:\n${text}`);
  }
}

const day = async (data: string) => Object.values((JSON.parse(await readFile(join(data, 'state.json'), 'utf8')) as AppState).days)[0]?.status;

const running = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/** The window is where nobody can see it, and it has not taken the keyboard. */
function assertOutOfSight(text: string) {
  const shown = [...text.matchAll(/window shown at (\{.*?\}), screens end at x=(-?\d+)/g)];
  assert.ok(shown.length > 0, text);
  for (const [, bounds, end] of shown) assert.ok(JSON.parse(bounds!).x >= Number(end), `${bounds} is on a screen ending at ${end}`);
  assert.doesNotMatch(text, /window focused/);
}

test('the app starts at the welcome, and its page can reach nothing but the bridge', async (t) => {
  const data = await folder(t);
  const app = await start(t, { data });
  await app.wait(`document.documentElement.dataset.phase === 'welcome'`);
  assert.equal(await app.js(`app.snapshot().then((s) => s.phase)`), 'welcome');
  assert.deepEqual(await app.js(`[typeof require, typeof process, typeof module, typeof ipcRenderer]`), ['undefined', 'undefined', 'undefined', 'undefined']);
  assert.deepEqual(
    await app.js(`Object.keys(window.app).sort()`),
    ['activity', 'alive', 'answer', 'close', 'endRide', 'finishWelcome', 'more', 'on', 'openPc', 'placementAnswer', 'placementStart', 'setLine', 'setSettings', 'skip', 'snapshot', 'startRide', 'traced'],
  );
  assert.equal(await app.js(`window.open('https://example.com')`), null);
  await app.js(`location.href = 'https://example.com/'`);
  await assert.rejects(app.js(`app.setLine('x'.repeat(500))`), /Refused call/);
  await assert.rejects(app.js(`app.answer('k', [1])`), /Refused call/);
  await sleep(500);
  assert.match(await app.js<string>(`location.href`), /^file:.*renderer\/index\.html$/);

  await app.js(`window.before = true; location.reload()`);
  await app.wait(`!window.before && document.documentElement.dataset.phase === 'welcome'`);

  assert.deepEqual(await app.js(`[innerWidth, innerHeight]`), [1440, 860]);
  await app.shot(join(data, 'shot.png'));
  assert.ok((await readFile(join(data, 'shot.png'))).length > 1000);
  assertOutOfSight(await log(data));
  assert.doesNotMatch(await log(data), /locking|lock released/);
  assert.deepEqual(app.errors, []);
});

test('the window size can be chosen and motion reduced, and input reaches the page', async (t) => {
  const app = await start(t, { data: await folder(t), size: [900, 700], reducedMotion: true });
  assert.deepEqual(await app.js(`[innerWidth, innerHeight, matchMedia('(prefers-reduced-motion: reduce)').matches]`), [900, 700, true]);
  await app.js(`document.body.innerHTML = '<input><button style="position:fixed;left:100px;top:100px">Go</button>';
    window.seen = [];
    document.querySelector('button').onclick = () => seen.push('click');
    document.querySelector('input').onkeydown = (e) => seen.push(e.key)`);
  await app.click('button');
  await app.js(`document.querySelector('input').focus()`);
  await app.type('ab');
  await app.key('Enter');
  await app.js(`onpointerup = (e) => seen.push('up at ' + e.clientX)`);
  await app.drag([[10, 10], [200, 200], [300, 300]]);
  assert.deepEqual(await app.js(`[seen, document.querySelector('input').value]`), [['click', 'Enter', 'up at 300'], 'ab']);
});

test('started in the background with nothing due it stays hidden, and a second launch shows it', async (t) => {
  const data = await folder(t);
  await start(t, { data, args: ['--background'] });
  await sleep(1000);
  assert.doesNotMatch(await log(data), /window shown/);

  const [code] = await within(run(t, { data }).exited, 'the second launch to end');
  assert.equal(code, 0, 'the second launch gives way to the first');
  assertOutOfSight(await logged(data, /window shown/));
});

test('started in the background with Start with Windows off, it ends without locking', async (t) => {
  const data = await folder(t, true);
  const [code] = await within(run(t, { data, args: ['--background'] }).exited, 'the app to end', 15_000);
  assert.equal(code, 0);
  assert.doesNotMatch(await log(data), /lock/);
});

test('a copy started to replace the one that runs takes its place, and keeps the progress', async (t) => {
  const data = await folder(t);
  await writeFile(join(data, 'state.json'), JSON.stringify({ ...newState('japanese'), firstRunDone: true, settings: { ...newState('japanese').settings, minutes: 9, startWithWindows: true }, days: {} }));
  const old = await start(t, { data, args: ['--background'], env: { LINGO_EXPRESS_NOW: '2027-01-06T09:00:00' } });
  await old.wait(`document.documentElement.dataset.phase === 'due'`);
  await old.js(`app.skip().then(() => true)`);
  await old.wait(`document.documentElement.dataset.phase === 'due' || document.documentElement.dataset.phase === 'free'`);
  await logged(data, /PC opened/);

  const fresh = await start(t, { data, args: ['--replace'], env: { LINGO_EXPRESS_NOW: '2027-01-06T09:05:00' } });
  const [code] = (await within(old.exited, 'the old copy to end')) as [number];
  assert.equal(code, 0);
  await fresh.wait(`document.documentElement.dataset.phase === 'free'`);
  assert.equal(await fresh.js(`app.snapshot().then((s) => s.settings.minutes)`), 9);
  // Two programs write these, in either order.
  for (const line of [/replacing the copy that is running/, /ending for a new copy/]) assert.match(await log(data), line);
  assert.deepEqual(fresh.errors, []);
});

test('the first start under the new name ends the copy that runs under the old one, and takes its progress along', async (t) => {
  const root = await folder(t);
  const [before, data] = [join(root, 'forcelanguage'), join(root, 'lingo-express')];
  await mkdir(before);
  await writeFile(join(before, 'state.json'), JSON.stringify({ ...newState('japanese'), firstRunDone: true, settings: { ...newState('japanese').settings, minutes: 9, startWithWindows: true } }));
  const old = await start(t, { data: before, args: ['--background'], env: { LINGO_EXPRESS_NOW: '2027-01-06T09:00:00' } });
  await old.wait(`document.documentElement.dataset.phase === 'due'`);
  await old.js(`app.skip().then(() => true)`);
  await logged(before, /PC opened/);

  // Without being asked to replace it, a new copy leaves it alone and moves nothing.
  const [code] = await within(run(t, { data }).exited, 'the new copy to give up', 15_000);
  assert.equal(code, 0);
  assert.deepEqual((await readdir(data)).filter((name) => name.startsWith('state')), []);

  const fresh = await start(t, { data, args: ['--replace'], env: { LINGO_EXPRESS_NOW: '2027-01-06T09:05:00' } });
  await within(old.exited, 'the old copy to end');
  await fresh.wait(`document.documentElement.dataset.phase === 'free'`);
  assert.equal(await fresh.js(`app.snapshot().then((s) => s.settings.minutes)`), 9);
  assert.match(await log(data), /progress brought over/);
  assert.ok((await readdir(before)).includes('state.json'));
  // From here on the new folder is the one in use, and its lock is the one that counts.
  await fresh.js(`app.setSettings({ minutes: 6 }).then(() => true)`);
  const [second] = await within(run(t, { data }).exited, 'a second copy to give up', 15_000);
  assert.equal(second, 0);
  const minutes = async (dir: string) => JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')).settings.minutes;
  assert.deepEqual([await minutes(data), await minutes(before)], [6, 9]);
  assert.deepEqual(fresh.errors, []);
});

test('a locked copy is not replaced: it stays locked, and the new one gives up', async (t) => {
  const data = await folder(t, true);
  const app = await start(t, { data });
  await logged(data, / locked\n/);
  const [code] = await within(run(t, { data, args: ['--replace'] }).exited, 'the new copy to give up', 15_000);
  assert.equal(code, 0);
  const text = await log(data);
  assert.match(text, /the copy that is running stays/);
  assert.doesNotMatch(text, /ending for a new copy|lock released/);
  assert.equal(await app.js(`app.snapshot().then((s) => s.locked)`), true);
});

test('a screen that stops responding while locked is let go within 10 seconds', async (t) => {
  const data = await folder(t, true);
  const app = await start(t, { data });
  await logged(data, / locked\n/);
  await sleep(1500);
  assert.doesNotMatch(await log(data), /lock released/, 'it beats');
  const blocked = Date.now();
  await app.js(`void setTimeout(() => { while (true) {} })`);
  await logged(data, /lock released: the screen stopped responding/, 10_000);
  assert.ok(Date.now() - blocked > 5000);
  await sleep(500);
  assert.equal(await day(data), 'left-early');
  assertOutOfSight(await log(data));
});

test('a screen that crashes while locked is let go at once, and so is a watchdog that dies', async (t) => {
  const crashed = await folder(t, true);
  const app = await start(t, { data: crashed });
  await logged(crashed, / locked\n/);
  app.crash();
  await logged(crashed, /lock released: the screen crashed/, 3000);

  const orphaned = await folder(t, true);
  await start(t, { data: orphaned });
  const text = await logged(orphaned, / locked\n/);
  // The watchdog of the app that this test has just started.
  process.kill(Number(/watchdog ready, pid (\d+)/.exec(text)![1]));
  await logged(orphaned, /lock released: the watchdog died/, 3000);
});

test('closing the app leaves no watchdog behind', async (t) => {
  const data = await folder(t, true);
  const app = await start(t, { data });
  const pid = Number(/watchdog ready, pid (\d+)/.exec(await logged(data, / locked\n/))![1]);
  assert.ok(running(pid));
  await app.close();
  for (let tries = 0; tries < 50 && running(pid); tries++) await sleep(100);
  assert.ok(!running(pid));
});

test('the lock test releases and quits after 30 seconds, whatever else happens', async (t) => {
  const data = await folder(t, true);
  const started = Date.now();
  const { exited } = run(t, { data, env: { LINGO_EXPRESS_LOCK_TEST: '1' } });
  await within(exited, 'the lock test to end', 45_000);
  assert.ok(Date.now() - started >= 29_000);
  const text = await log(data);
  assert.match(text, / locked\n/);
  assert.match(text, /lock released: the lock test is over/);
  assert.match(text, /lock test over/);
});

test('started in the background, an app that cannot start still shows why, and never locks', async (t) => {
  const data = await folder(t);
  await mkdir(join(data, 'state.json'));
  const app = await start(t, { data, args: ['--background'] });
  await app.wait(`/Cannot read state\\.json/.test(document.body.textContent)`);
  const text = await logged(data, /window shown/, 5000);
  assert.doesNotMatch(text, /locking/);
  assertOutOfSight(text);
});

test('the page is granted no permission', async (t) => {
  const app = await start(t, { data: await folder(t) });
  await app.wait(`document.documentElement.dataset.phase === 'welcome'`);
  assert.deepEqual(
    await app.js(`Promise.all(['notifications', 'geolocation', 'camera', 'microphone'].map((name) => navigator.permissions.query({ name }).then((each) => each.state)))`),
    ['denied', 'denied', 'denied', 'denied'],
  );
  assert.equal(await app.js(`Notification.requestPermission()`), 'denied');
});

test('when the app cannot start it says why in a plain window that never locks', async (t) => {
  const data = await folder(t);
  // A folder where the state file should be cannot be read.
  await mkdir(join(data, 'state.json'));
  const app = await start(t, { data });
  await app.wait(`/Cannot read state\\.json/.test(document.body.textContent)`);
  assert.equal(await app.js(`[typeof window.app, document.querySelector('button').textContent].join()`), 'undefined,Close');
  const text = await log(data);
  assert.match(text, /could not start/);
  assert.doesNotMatch(text, /locking/);
  assertOutOfSight(text);
  await app.click('button').catch(() => {});
  await within(app.exited, 'the app to end');
});

test('a broken translation is logged and the course loads in English', async (t) => {
  const data = await folder(t);
  const packs = await mkdtemp(join(tmpdir(), 'fl-packs-'));
  cleanup(t).folders.push(packs);
  await cp(join(root, 'packs', 'japanese'), join(packs, 'japanese'), { recursive: true });
  await writeFile(join(packs, 'japanese', 'text', 'tr.json'), '{ nonsense');
  const app = await start(t, { data, env: { LINGO_EXPRESS_PACKS: packs, LINGO_EXPRESS_LOCALE: 'tr-TR' } });
  await app.wait(`document.documentElement.dataset.phase === 'welcome'`);
  assert.deepEqual(await app.js(`window.app.snapshot().then((s) => [s.settings.ui, s.line.manifest.lineName])`), ['tr', 'Japanese Line']);
  await logged(data, /Pack japanese: text\/tr\.json/);
});

test('on a Turkish system the page that says why the app cannot start is in Turkish', async (t) => {
  const data = await folder(t);
  await mkdir(join(data, 'state.json'));
  const app = await start(t, { data, env: { LINGO_EXPRESS_LOCALE: 'tr' } });
  await app.wait(`/Lingo Express açılamadı/.test(document.body.textContent)`);
  assert.deepEqual(
    await app.js(`[document.documentElement.lang, document.querySelector('p').lang, document.querySelector('p').textContent, document.querySelector('button').textContent]`),
    ['tr', 'tr', 'Kayıt dosyası okunamadı: state.json', 'Kapat'],
  );
});
