// The lock, tried with stand-ins: nothing here starts Electron or touches the screen.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { CALLS, checkCall, fromOwnPage } from '../src/main/ipc.ts';
import { Lock, modeFrom, reveal, setStartup, startWatchdog, takeover, type Guard } from '../src/main/lock.ts';
import { AppService } from '../src/main/service.ts';
import { pathToFileURL } from 'node:url';

const root = join(import.meta.dirname, '..');

test('only the development variable turns the real lock off, and off-screen needs it', () => {
  assert.deepEqual(modeFrom({}), { dev: false, offscreen: false, takeOver: true });
  assert.deepEqual(modeFrom({ FORCELANGUAGE_DEV: '1' }), { dev: true, offscreen: false, takeOver: false });
  assert.deepEqual(modeFrom({ FORCELANGUAGE_DEV: '1', FORCELANGUAGE_OFFSCREEN: '1' }), { dev: true, offscreen: true, takeOver: false });
  assert.deepEqual(modeFrom({ FORCELANGUAGE_OFFSCREEN: '1' }), { dev: false, offscreen: false, takeOver: true });
});

/** A window, a screen and a window class that write down every call. */
function screenAndWindow() {
  const calls: string[] = [];
  const handlers = new Map<string, () => void>();
  const listen = (name: string) => ({
    on: (event: string, fn: () => void) => void handlers.set(`${name} ${event}`, fn),
    removeListener: (event: string) => void handlers.delete(`${name} ${event}`),
  });
  const note = (name: string) => (...args: unknown[]) => void calls.push([name, ...args.map((arg) => JSON.stringify(arg))].join(' '));
  const displays = [{ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }, { id: 2, bounds: { x: 1920, y: 0, width: 1280, height: 720 } }];
  const win = {
    ...listen('window'),
    setKiosk: note('kiosk'), setAlwaysOnTop: note('onTop'), focus: note('focus'), moveTop: note('moveTop'),
    restore: note('restore'), isMinimized: () => true, isDestroyed: () => false,
    setBounds: note('bounds'), getBounds: () => displays[0]!.bounds,
  };
  const screen = { ...listen('screen'), getAllDisplays: () => displays, getDisplayMatching: () => displays[0]! };
  const Cover = class {
    constructor(options: { backgroundColor?: string }) { calls.push(`cover ${options.backgroundColor}`); }
    setBounds = note('coverBounds');
    setAlwaysOnTop = note('coverOnTop');
    showInactive = note('coverShow');
    destroy = note('coverDestroy');
    isDestroyed = () => false;
  };
  const app = { setLoginItemSettings: note('login') };
  return { calls, handlers, displays, app, electron: { win, screen, Cover } as never };
}

test('in development nothing takes over the computer and no startup entry is made', () => {
  const { calls, handlers, app, electron } = screenAndWindow();
  const mode = modeFrom({ FORCELANGUAGE_DEV: '1' });
  const taking = takeover(mode, electron);
  taking.apply();
  taking.undo();
  setStartup(mode, app, true, 'C:\\a b\\app');
  setStartup(mode, app, false, 'C:\\a b\\app');
  assert.deepEqual(calls, []);
  assert.equal(handlers.size, 0);
});

test('in development the window is shown without ever taking focus', () => {
  const calls: string[] = [];
  const note = (name: string) => () => void calls.push(name);
  const win = { showInactive: note('showInactive'), show: note('show'), focus: note('focus'), restore: note('restore'), isMinimized: () => true } as never;
  reveal(modeFrom({ FORCELANGUAGE_DEV: '1' }), win);
  reveal(modeFrom({ FORCELANGUAGE_DEV: '1', FORCELANGUAGE_OFFSCREEN: '1' }), win);
  assert.deepEqual(calls, ['showInactive', 'showInactive']);
  calls.length = 0;
  reveal(modeFrom({}), win);
  assert.deepEqual(calls, ['restore', 'show', 'focus']);
});

test('locked, the window is a kiosk on top, the other screen is covered and focus is taken back', () => {
  const { calls, handlers, displays, electron } = screenAndWindow();
  const taking = takeover(modeFrom({}), electron);
  taking.apply();
  assert.ok(calls.includes('kiosk true'));
  assert.ok(calls.includes('onTop true "screen-saver"'));
  assert.ok(calls.includes('cover #edf2ee'));
  assert.equal(calls.filter((call) => call.startsWith('cover ')).length, 1);

  calls.length = 0;
  handlers.get('window blur')!();
  handlers.get('window minimize')!();
  assert.deepEqual(calls.filter((call) => /focus|restore/.test(call)), ['focus', 'restore', 'focus']);

  calls.length = 0;
  displays.pop();
  handlers.get('screen display-removed')!();
  assert.ok(calls.some((call) => call === 'coverDestroy'));
  assert.ok(!calls.some((call) => call.startsWith('cover ')));

  calls.length = 0;
  taking.undo();
  assert.ok(calls.includes('kiosk false'));
  assert.ok(calls.includes('onTop false'));
  assert.equal(handlers.size, 0);
});

test('the startup entry starts this app in the background', () => {
  const { calls, app } = screenAndWindow();
  setStartup(modeFrom({}), app, true, 'C:\\a b\\app');
  assert.deepEqual(calls, ['login {"openAtLogin":true,"args":["\\"C:\\\\a b\\\\app\\"","--background"]}']);
});

/** A lock over a watchdog and a window that only write down what they are asked. */
function lockWith(t: TestContext, o: { start?: () => Promise<Guard>; apply?: () => void } = {}) {
  const calls: string[] = [];
  let death = () => {};
  const guard: Guard = {
    arm: () => void calls.push('arm'), beat: () => void calls.push('beat'), disarm: () => void calls.push('disarm'),
    stop: () => void calls.push('stop'), onDeath: (fn) => void (death = fn),
  };
  const lock = new Lock({
    start: o.start ?? (async () => guard),
    takeover: { apply: o.apply ?? (() => void calls.push('apply')), undo: () => void calls.push('undo') },
    letGo: (reason) => void calls.push(`let go: ${reason}`),
    tickMs: 20,
    silentTicks: 5,
  });
  t.after(() => lock.release());
  return { lock, calls, guard, die: () => death() };
}

test('the watchdog is ready and armed before the window locks', async (t) => {
  const { lock, calls, guard } = lockWith(t, {});
  let ready = (_: Guard) => {};
  const slow = lockWith(t, { start: () => new Promise((resolve) => (ready = resolve)) });
  const engaging = slow.lock.engage();
  await sleep(10);
  assert.deepEqual(slow.calls, [], 'nothing before the watchdog is ready');
  assert.equal(slow.lock.locked, true);
  ready(guard);
  await engaging;
  assert.deepEqual(slow.calls, ['apply']);
  assert.deepEqual(calls, ['arm']);
  assert.ok(!lock.locked);
});

test('with no watchdog the window never locks', async (t) => {
  const { lock, calls } = lockWith(t, { start: async () => Promise.reject(new Error('no exe')) });
  await lock.engage();
  assert.deepEqual(calls, ['undo', 'let go: the watchdog could not start: no exe']);
  assert.equal(lock.locked, false);
});

test('a lock that is released while the watchdog starts never locks', async (t) => {
  let ready = (_: Guard) => {};
  const made = lockWith(t, { start: () => new Promise((resolve) => (ready = resolve)) });
  const engaging = made.lock.engage();
  made.lock.release();
  ready(made.guard);
  await engaging;
  assert.deepEqual(made.calls, ['undo', 'stop']);
});

test('a watchdog that dies, a window that cannot lock, or a failure lets go, undoing the window first', async (t) => {
  const dead = lockWith(t);
  await dead.lock.engage();
  dead.die();
  assert.deepEqual(dead.calls, ['arm', 'apply', 'undo', 'disarm', 'stop', 'let go: the watchdog died']);

  const broken = lockWith(t, { apply: () => { throw new Error('no kiosk'); } });
  await broken.lock.engage();
  assert.equal(broken.calls.at(-1), 'let go: the window could not be locked: no kiosk');
  assert.ok(broken.calls.includes('undo'));

  const failed = lockWith(t);
  await failed.lock.engage();
  failed.lock.fail('the screen crashed');
  failed.lock.fail('again');
  assert.deepEqual(failed.calls.filter((call) => call.startsWith('let go')), ['let go: the screen crashed']);
});

test('silence from the screen lets go; beats and a sleeping or locked PC do not', async (t) => {
  const { lock, calls } = lockWith(t);
  await lock.engage();
  for (let n = 0; n < 10; n++) {
    await sleep(20);
    lock.beat();
  }
  assert.equal(lock.locked, true);
  assert.ok(calls.includes('beat'));

  lock.pause('screen');
  lock.pause('sleep');
  await sleep(300);
  lock.resume('sleep');
  await sleep(300);
  assert.equal(lock.locked, true, 'the screen is still locked');
  assert.equal(calls.at(-1), 'disarm');
  lock.resume('screen');
  assert.equal(calls.at(-1), 'arm');
  await sleep(400);
  assert.equal(lock.locked, false);
  assert.equal(calls.at(-1), 'let go: the screen stopped responding');
});

test('a real watchdog is started, confirmed ready, and noticed when it ends', async (t) => {
  const script = join(root, 'src', 'main', 'watchdog.ts');
  const guard = await startWatchdog({ exe: process.execPath, script, pid: process.pid, timeoutMs: 60_000 });
  const died = new Promise<void>((resolve) => guard.onDeath(resolve));
  t.after(() => guard.stop());
  guard.arm();
  guard.beat();
  guard.disarm();
  guard.stop();
  await died;
  await assert.rejects(startWatchdog({ exe: process.execPath, script: join(root, 'missing.ts'), pid: process.pid, timeoutMs: 1000 }));
  await assert.rejects(startWatchdog({ exe: join(root, 'missing.exe'), script, pid: process.pid, timeoutMs: 1000 }));
});

test('calls into the app are refused unless their arguments have the right type and size', () => {
  const long = 'x'.repeat(201);
  assert.deepEqual(checkCall('snapshot', []), []);
  assert.deepEqual(checkCall('answer', ['stop:a:1', ['a', 'b']]), ['stop:a:1', ['a', 'b']]);
  assert.deepEqual(checkCall('answer', ['k', 'x'.repeat(200)]).length, 2);
  checkCall('traced', ['k', true]);
  checkCall('setSettings', [{ minutes: 8 }]);
  checkCall('finishWelcome', [{ minutes: 7, startWithWindows: false, place: true }]);
  checkCall('placementAnswer', [null]);
  const bad: [string, unknown[]][] = [
    ['snapshot', [1]], ['answer', ['k']], ['answer', ['k', long]], ['answer', [long, 'a']], ['answer', ['k', Array(41).fill('a')]],
    ['answer', ['k', [long]]], ['answer', ['k', [1]]], ['answer', ['k', { length: 1 }]], ['traced', ['k', 'yes']],
    ['setSettings', [null]], ['setSettings', [{ minutes: '8' }]], ['setSettings', [{ other: 1 }]], ['setSettings', [[]]],
    ['finishWelcome', [{ minutes: 7 }]], ['setLine', [7]], ['placementStart', []], ['placementAnswer', [1]],
    ['constructor', []], ['nothing', []],
  ];
  for (const [name, args] of bad) assert.throws(() => checkCall(name, args), `${name} ${JSON.stringify(args)}`);
});

test('every call the page may make is one the service answers', () => {
  for (const name of Object.keys(CALLS)) {
    if (name !== 'alive') assert.equal(typeof AppService.prototype[name as keyof AppService], 'function', name);
  }
});

test('only the app\'s own page counts as the sender', () => {
  const page = join(root, 'dist', 'renderer', 'index.html');
  assert.ok(fromOwnPage(pathToFileURL(page).href, page));
  for (const url of ['https://example.com/index.html', 'data:text/html,x', pathToFileURL(join(root, 'other.html')).href, '', 'file://server/share/index.html']) {
    assert.ok(!fromOwnPage(url, page), url);
  }
});

test('nothing outside lock.ts can take over the computer', async () => {
  const dir = join(root, 'src', 'main');
  for (const name of await readdir(dir)) {
    if (name === 'lock.ts') continue;
    const source = await readFile(join(dir, name), 'utf8');
    assert.doesNotMatch(source, /setKiosk|setAlwaysOnTop|setLoginItemSettings|\.focus\(|moveTop|setFullScreen|kiosk:|alwaysOnTop:|fullscreen:|globalShortcut/i, name);
  }
});
