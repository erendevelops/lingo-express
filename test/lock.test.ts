// The lock, tried with stand-ins: nothing here starts Electron or touches the screen.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { CALLS, checkCall, fromOwnPage } from '../src/main/ipc.ts';
import { REPLACE, secondLaunch } from '../src/main/events.ts';
import { Lock, modeFrom, processRunning, reveal, revealUnlessAside, keepStartup, setStartup, startWatchdog, takeover, type Guard } from '../src/main/lock.ts';
import { AppService } from '../src/main/service.ts';
import { pathToFileURL } from 'node:url';

const root = join(import.meta.dirname, '..');

test('only the development variable turns the real lock off, and off-screen needs it', () => {
  assert.deepEqual(modeFrom({}), { dev: false, offscreen: false, takeOver: true });
  assert.deepEqual(modeFrom({ LINGO_EXPRESS_DEV: '1' }), { dev: true, offscreen: false, takeOver: false });
  assert.deepEqual(modeFrom({ LINGO_EXPRESS_DEV: '1', LINGO_EXPRESS_OFFSCREEN: '1' }), { dev: true, offscreen: true, takeOver: false });
  assert.deepEqual(modeFrom({ LINGO_EXPRESS_OFFSCREEN: '1' }), { dev: false, offscreen: false, takeOver: true });
});

/** A window, a screen and a window class that write down every call, and a Task Manager to open. */
function screenAndWindow() {
  const calls: string[] = [];
  const handlers = new Map<string, () => void>();
  const listen = (name: string) => ({
    on: (event: string, fn: () => void) => void handlers.set(`${name} ${event}`, fn),
    removeListener: (event: string) => void handlers.delete(`${name} ${event}`),
  });
  const note = (name: string) => (...args: unknown[]) => void calls.push([name, ...args.map((arg) => JSON.stringify(arg))].join(' '));
  const displays = [{ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }, { id: 2, bounds: { x: 1920, y: 0, width: 1280, height: 720 } }];
  /** `taskManager` is what a search says: undefined is a search that tells nothing. */
  const state = { minimised: false, focused: false, taskManager: false as boolean | undefined, checks: 0, keysHeld: false, holds: 0 };
  const keys = { hold: () => { state.keysHeld = true; state.holds++; }, free: () => void (state.keysHeld = false) };
  const win = {
    ...listen('window'),
    setKiosk: note('kiosk'), setAlwaysOnTop: note('onTop'), moveTop: note('moveTop'),
    focus: () => { state.focused = true; calls.push('focus'); },
    isFocused: () => state.focused,
    restore: () => { state.minimised = false; calls.push('restore'); },
    // As on Windows, minimising tells whoever listens, at once.
    minimize: () => { state.minimised = true; state.focused = false; calls.push('minimize'); handlers.get('window minimize')?.(); },
    isMinimized: () => state.minimised, isDestroyed: () => false,
    setBounds: note('bounds'), getBounds: () => displays[0]!.bounds,
  };
  const screen = { ...listen('screen'), getAllDisplays: () => displays, getDisplayMatching: () => displays[0]! };
  const Cover = class {
    constructor(options: { backgroundColor?: string }) { calls.push(`cover ${options.backgroundColor}`); }
    setBounds = note('coverBounds');
    setAlwaysOnTop = note('coverOnTop');
    showInactive = note('coverShow');
    hide = note('coverHide');
    destroy = note('coverDestroy');
    isDestroyed = () => false;
  };
  const app = { setLoginItemSettings: note('login') };
  const taskManagerOpen = async () => {
    state.checks++;
    return state.taskManager;
  };
  return { calls, handlers, displays, app, state, electron: { win, screen, Cover, keys, taskManagerOpen } as never };
}

/** Lets a check that has answered be acted on. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('in development nothing takes over the computer and no startup entry is made', async () => {
  const { calls, handlers, app, state, electron } = screenAndWindow();
  const mode = modeFrom({ LINGO_EXPRESS_DEV: '1' });
  const taking = takeover(mode, electron);
  taking.apply();
  await settle();
  taking.undo();
  setStartup(mode, app, true, ['C:\\a b\\app']);
  setStartup(mode, app, false, ['C:\\a b\\app']);
  assert.deepEqual(calls, []);
  assert.equal(handlers.size, 0);
  assert.equal(state.checks, 0);
  assert.equal(state.holds, 0);
});

test('in development the window is shown without ever taking focus', () => {
  const calls: string[] = [];
  const note = (name: string) => () => void calls.push(name);
  const win = { showInactive: note('showInactive'), show: note('show'), focus: note('focus'), restore: note('restore'), isMinimized: () => true } as never;
  reveal(modeFrom({ LINGO_EXPRESS_DEV: '1' }), win);
  reveal(modeFrom({ LINGO_EXPRESS_DEV: '1', LINGO_EXPRESS_OFFSCREEN: '1' }), win);
  assert.deepEqual(calls, ['showInactive', 'showInactive']);
  calls.length = 0;
  reveal(modeFrom({}), win);
  assert.deepEqual(calls, ['restore', 'show', 'focus']);
});

test('locked, the window is a kiosk on top, the other screen is covered and focus is taken back', async () => {
  const { calls, handlers, displays, state, electron } = screenAndWindow();
  const taking = takeover(modeFrom({}), electron);
  state.minimised = true;
  taking.apply();
  assert.deepEqual(calls.slice(0, 2), ['restore', 'kiosk true'], 'a minimised window is restored first');
  await settle();
  assert.ok(calls.includes('onTop true "screen-saver"'));
  assert.ok(calls.includes('coverOnTop true "screen-saver"'));
  assert.ok(calls.includes('cover #edf2ee'));
  assert.equal(calls.filter((call) => call.startsWith('cover ')).length, 1);

  calls.length = 0;
  state.focused = false;
  handlers.get('window blur')!();
  await settle();
  assert.ok(calls.includes('focus'));
  calls.length = 0;
  state.minimised = true;
  state.focused = false;
  handlers.get('window minimize')!();
  await settle();
  assert.deepEqual(calls.filter((call) => /focus|restore/.test(call)), ['restore', 'focus']);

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

/** What would show the lock or raise it. */
const RAISES = /^(kiosk true|onTop true|coverOnTop true|coverShow|cover |focus|moveTop|restore)/;

test('while Task Manager runs the lock is out of the way altogether, and comes back when it closes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { calls, handlers, state, electron } = screenAndWindow();
  const taking = takeover(modeFrom({}), electron);
  taking.apply();
  await settle();
  assert.equal(taking.aside, false);

  calls.length = 0;
  state.taskManager = true;
  handlers.get('window blur')!();
  assert.equal(calls.length, 0, 'nothing before the check answers');
  await settle();
  assert.deepEqual(calls, ['kiosk false', 'onTop false', 'minimize', 'coverHide']);
  assert.equal(taking.aside, true);

  // It stays away, looking every 2 s, and minimising brings nothing back.
  calls.length = 0;
  const before = state.checks;
  handlers.get('window minimize')!();
  await settle();
  assert.equal(state.checks, before, 'its own minimising asks nothing');
  for (let n = 0; n < 2; n++) {
    t.mock.timers.tick(2000);
    await settle();
  }
  assert.ok(state.checks >= before + 2);
  assert.equal(calls.length, 0);

  state.taskManager = false;
  t.mock.timers.tick(2000);
  await settle();
  assert.equal(calls.length, 0, 'one answer is not enough');
  t.mock.timers.tick(2000);
  await settle();
  // The order of apply().
  assert.deepEqual(calls, ['restore', 'kiosk true', 'onTop true "screen-saver"', 'coverShow', 'coverOnTop true "screen-saver"', 'focus', 'moveTop']);
  assert.equal(taking.aside, false);
  taking.undo();
});

test('the Windows key is held back only while the lock is in its place', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { handlers, state, electron } = screenAndWindow();
  const taking = takeover(modeFrom({}), electron);
  const pass = async (ms: number) => {
    t.mock.timers.tick(ms);
    await settle();
  };
  taking.apply();
  assert.equal(state.keysHeld, false, 'not before the first look for Task Manager');
  await settle();
  assert.equal(state.keysHeld, true);
  const holds = state.holds;
  await pass(5000);
  assert.equal(state.holds, holds + 1, 'asked for again, should Windows have dropped it');

  state.taskManager = true;
  handlers.get('window blur')!();
  await settle();
  assert.equal(state.keysHeld, false, 'free for Task Manager');
  state.taskManager = false;
  await pass(2000);
  await pass(2000);
  assert.equal(state.keysHeld, true, 'held again once it is closed');

  taking.undo();
  assert.equal(state.keysHeld, false);
  await pass(5000);
  assert.equal(state.keysHeld, false);
});

test('a screen that changes while the lock is out of the way is covered only when it returns', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { calls, handlers, displays, state, electron } = screenAndWindow();
  state.taskManager = true;
  const taking = takeover(modeFrom({}), electron);
  taking.apply();
  await settle();

  calls.length = 0;
  displays.push({ id: 3, bounds: { x: -800, y: 0, width: 800, height: 600 } });
  handlers.get('screen display-added')!();
  handlers.get('screen display-metrics-changed')!();
  await settle();
  assert.equal(calls.length, 0);

  state.taskManager = false;
  for (let n = 0; n < 2; n++) {
    t.mock.timers.tick(2000);
    await settle();
  }
  assert.equal(calls.filter((call) => call.startsWith('cover ')).length, 2);
  assert.equal(calls.filter((call) => call === 'coverDestroy').length, 1);
  assert.equal(calls.filter((call) => call === 'coverOnTop true "screen-saver"').length, 2);
  assert.ok(calls.indexOf('kiosk true') < calls.findIndex((call) => call.startsWith('cover ')));
  taking.undo();
});

test('undone while out of the way, everything stays released', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { calls, handlers, state, electron } = screenAndWindow();
  state.taskManager = true;
  const taking = takeover(modeFrom({}), electron);
  taking.apply();
  await settle();

  calls.length = 0;
  taking.undo();
  assert.ok(calls.includes('kiosk false') && calls.includes('onTop false') && calls.includes('coverDestroy'));
  assert.deepEqual(calls.filter((call) => RAISES.test(call)), []);
  assert.equal(handlers.size, 0);
  assert.equal(taking.aside, false);
  calls.length = 0;
  state.taskManager = false;
  t.mock.timers.tick(10_000);
  await settle();
  assert.equal(calls.length, 0);
});

test('a Task Manager that starts late is seen 1 s or 3 s after the focus is lost', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const after of [1000, 3000]) {
    const { calls, handlers, state, electron } = screenAndWindow();
    const taking = takeover(modeFrom({}), electron);
    taking.apply();
    await settle();
    handlers.get('window blur')!();
    await settle();
    if (after === 3000) {
      t.mock.timers.tick(1000);
      await settle();
    }
    state.taskManager = true;
    calls.length = 0;
    t.mock.timers.tick(after === 1000 ? 1000 : 2000);
    await settle();
    assert.ok(calls.includes('minimize'), `${after}`);
    taking.undo();
  }
});

test('a Task Manager that runs when the lock starts keeps it from going on top', async () => {
  const { calls, state, electron } = screenAndWindow();
  state.taskManager = true;
  const taking = takeover(modeFrom({}), electron);
  taking.apply();
  await settle();
  assert.deepEqual(calls.filter((call) => /focus|onTop true|OnTop true/.test(call)), []);
  taking.undo();
});

test('one check at a time, and nothing from a check or a timer once the lock is off', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { calls, handlers, electron } = screenAndWindow();
  const answers: ((running: boolean) => void)[] = [];
  Object.assign(electron, { taskManagerOpen: () => new Promise<boolean>((resolve) => answers.push(resolve)) });
  const taking = takeover(modeFrom({}), electron);
  taking.apply();
  handlers.get('window blur')!();
  t.mock.timers.tick(1000);
  assert.equal(answers.length, 1);
  taking.undo();
  calls.length = 0;
  answers[0]!(false);
  await settle();
  t.mock.timers.tick(10_000);
  await settle();
  assert.equal(calls.length, 0);
  assert.equal(answers.length, 1);

  // Locked again while an old check is still out: its answer is not used, and a new one is asked for.
  taking.apply();
  taking.undo();
  taking.apply();
  calls.length = 0;
  answers[1]!(true);
  await settle();
  assert.equal(calls.length, 0);
  assert.equal(answers.length, 3);
  answers[2]!(false);
  await settle();
  assert.ok(calls.includes('onTop true "screen-saver"'));
  taking.undo();
});

/** A lock in place over the stand-ins, with timers that the test moves. */
async function inPlace(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const made = screenAndWindow();
  const taking = takeover(modeFrom({}), made.electron);
  t.after(() => taking.undo());
  taking.apply();
  await settle();
  made.calls.length = 0;
  const pass = async (ms: number) => {
    t.mock.timers.tick(ms);
    await settle();
  };
  return { ...made, taking, pass };
}

test('a Task Manager that opens without a blur is still seen, within 5 s, for as long as the lock is on', async (t) => {
  const { calls, state, taking, pass } = await inPlace(t);
  for (let n = 0; n < 20; n++) await pass(5000);
  assert.equal(taking.aside, false);
  state.taskManager = true;
  await pass(5000);
  assert.equal(taking.aside, true);
  assert.ok(calls.includes('minimize'));
  taking.undo();
  const checks = state.checks;
  for (let n = 0; n < 5; n++) await pass(5000);
  assert.equal(state.checks, checks, 'nothing looks once the lock is off');
});

test('a periodic look that finds nothing leaves a lock that has the focus alone, and takes the focus back when it has not', async (t) => {
  const { calls, state, pass } = await inPlace(t);
  for (const answer of [false, undefined]) {
    state.taskManager = answer;
    const checks = state.checks;
    await pass(5000);
    await pass(5000);
    assert.equal(state.checks, checks + 2);
    assert.deepEqual(calls, []);
  }
  // The Start menu kept it, say.
  state.focused = false;
  await pass(5000);
  assert.ok(calls.includes('focus') && calls.includes('onTop true "screen-saver"'), calls.join());
});

test('out of the way, a search that tells nothing is not taken to say that Task Manager is gone', async (t) => {
  const { state, taking, pass } = await inPlace(t);
  const answers = async (...said: (boolean | undefined)[]) => {
    for (const answer of said) {
      state.taskManager = answer;
      await pass(2000);
    }
  };
  await pass(5000);
  state.taskManager = true;
  await pass(5000);
  assert.equal(taking.aside, true);
  await answers(undefined, undefined, undefined);
  assert.equal(taking.aside, true);
  await answers(false, true, false);
  assert.equal(taking.aside, true, '"running" starts the count again');
  await answers(undefined);
  assert.equal(taking.aside, true);
  await answers(false);
  assert.equal(taking.aside, false, 'two "not running", a failed search between them');
});

test('searches that keep failing cannot keep the lock out of the way for ever: it returns after ten in a row', async (t) => {
  const { state, taking, pass } = await inPlace(t);
  state.taskManager = true;
  await pass(5000);
  state.taskManager = undefined;
  for (let n = 0; n < 9; n++) await pass(2000);
  assert.equal(taking.aside, true);
  await pass(2000);
  assert.equal(taking.aside, false);
});

test('covers rebuilt on the way back are not rebuilt again the next time', async (t) => {
  const { calls, handlers, state, pass } = await inPlace(t);
  const away = async (change: boolean) => {
    state.taskManager = true;
    handlers.get('window blur')!();
    await settle();
    if (change) handlers.get('screen display-added')!();
    state.taskManager = false;
    calls.length = 0;
    for (let n = 0; n < 2; n++) await pass(2000);
    return calls.filter((call) => call.startsWith('cover ')).length;
  };
  assert.equal(await away(true), 1);
  assert.equal(await away(false), 0);
  assert.ok(calls.includes('coverShow'));
});

test('while the lock is out of the way, neither the lock coming again nor a second launch brings the window up', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { calls, state, electron } = screenAndWindow();
  state.taskManager = true;
  const guard: Guard = { arm() {}, beat() {}, disarm() {}, stop() {}, onDeath() {} };
  const lock = new Lock({ start: async () => guard, takeover: takeover(modeFrom({}), electron), letGo() {} });
  t.after(() => lock.release());
  await lock.engage();
  await settle();
  assert.equal(lock.aside, true);

  const win = (electron as { win: never }).win;
  const shown: string[] = [];
  const second = (argv: string[], say = 'shown', o: object = {}, again = false) =>
    secondLaunch(argv, { window: win, aside: lock.aside, locked: lock.locked, show: () => void shown.push(say), end: () => void shown.push('ended'), ...o }, again);
  const launch = () => second([]);
  calls.length = 0;
  revealUnlessAside(modeFrom({}), win, lock.aside);
  await lock.engage();
  launch();
  // Nor does a copy that is to take its place end it.
  second([REPLACE]);
  assert.deepEqual([calls, shown], [[], []]);

  lock.release();
  launch();
  second(['--background'], 'background');
  second([], 'no window', { window: undefined });
  assert.deepEqual(shown, ['shown']);
  second([REPLACE]);
  assert.deepEqual(shown.splice(0), ['shown', 'ended']);
  // Locked and in sight, it is shown once, however often the new copy asks.
  second([REPLACE], 'locked', { locked: true });
  second([REPLACE], 'asked again', { locked: true }, true);
  assert.deepEqual(shown, ['locked']);
  const open: string[] = [];
  const note = (name: string) => () => void open.push(name);
  revealUnlessAside(modeFrom({}), { show: note('show'), focus: note('focus'), isMinimized: () => false } as never, false);
  assert.deepEqual(open, ['show', 'focus']);
});

test('the lock test has Electron before its countdown, and gives the lock 30 s with 33 s and 40 s behind it', async () => {
  const tool = await readFile(join(root, 'tools', 'lock-test.ts'), 'utf8');
  const before = (first: string, then: string) => {
    assert.ok(tool.includes(first) && tool.includes(then), `${first}, ${then}`);
    assert.ok(tool.indexOf(first) < tool.indexOf(then), `${first} comes before ${then}`);
  };
  before("'build.mjs'", "require(import.meta.url)('electron')".replace('require', 'createRequire'));
  before("createRequire(import.meta.url)('electron')", 'It starts in 8 seconds');
  before('It starts in 8 seconds', 'await sleep(8000)');
  assert.match(tool, /app\.kill\(\), 40_000\)/);
  assert.doesNotMatch(tool, /20 seconds|23 seconds/);
  const main = await readFile(join(root, 'src', 'main', 'main.ts'), 'utf8');
  assert.match(main, /LOCK_TEST_MS = 30_000;/);
  assert.match(main, /LOCK_TEST_HARD_MS = 33_000;/);
});

test('a check that fails counts as not running', async () => {
  const { calls, electron } = screenAndWindow();
  Object.assign(electron, { taskManagerOpen: () => Promise.reject(new Error('no tasklist')) });
  const taking = takeover(modeFrom({}), electron);
  taking.apply();
  await settle();
  assert.ok(calls.includes('onTop true "screen-saver"'));
  taking.undo();
});

test('a running program is found by its image name, and a broken search tells nothing', async () => {
  assert.equal(await processRunning('node.exe'), true);
  assert.equal(await processRunning('no-such-program.exe'), false);
  assert.equal(await processRunning('node.exe', join(root, 'missing.exe')), undefined);
});

test('the startup entry starts this app in the background', () => {
  const { calls, app } = screenAndWindow();
  setStartup(modeFrom({}), app, true, ['C:\\a b\\app']);
  // Installed, there is no folder to name.
  setStartup(modeFrom({}), app, true, []);
  assert.deepEqual(calls, ['login {"openAtLogin":true,"args":["C:\\\\a b\\\\app","--background"]}', 'login {"openAtLogin":true,"args":["--background"]}']);
});

test('at each start the startup entry is written again, and one turned off in Task Manager stays off', () => {
  const calls: unknown[] = [];
  const appWith = (launchItems: { enabled: boolean }[]) =>
    ({ getLoginItemSettings: () => ({ launchItems }), setLoginItemSettings: (entry: unknown) => void calls.push(entry) }) as never;
  const args = ['C:\\a b\\app', '--background'];
  for (const items of [[], [{ enabled: true }], [{ enabled: false }]]) keepStartup(modeFrom({}), appWith(items), [args[0]!]);
  assert.deepEqual(calls, [true, true, false].map((enabled) => ({ openAtLogin: true, enabled, args })));
  keepStartup(modeFrom({ LINGO_EXPRESS_DEV: '1' }), appWith([]), [args[0]!]);
  assert.equal(calls.length, 3);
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
    engaged: () => void calls.push('engaged'),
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
  assert.deepEqual(slow.calls, ['apply', 'engaged']);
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
  assert.deepEqual(dead.calls, ['arm', 'apply', 'engaged', 'undo', 'disarm', 'stop', 'let go: the watchdog died']);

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
  calls.length = 0;
  await sleep(300);
  lock.resume('sleep');
  await sleep(300);
  assert.equal(lock.locked, true, 'the screen is still locked');
  assert.ok(calls.filter((call) => call === 'beat').length >= 5, 'main beats for the screen');
  assert.ok(!calls.includes('disarm') && !calls.some((call) => call.startsWith('let go')));
  lock.resume('screen');
  await sleep(400);
  assert.equal(lock.locked, false);
  assert.equal(calls.at(-1), 'let go: the screen stopped responding');
});

test('engaging while the PC is locked or asleep arms the watchdog all the same', async (t) => {
  const { lock, calls } = lockWith(t);
  lock.pause('screen');
  await lock.engage();
  assert.equal(calls[0], 'arm');
  await sleep(200);
  assert.ok(calls.includes('beat'));
  assert.equal(lock.locked, true);
});

test('"engaged" is said once, when the lock is in place, also when it is asked for twice', async (t) => {
  let ready = (_: Guard) => {};
  const made = lockWith(t, { start: () => new Promise((resolve) => (ready = resolve)) });
  const first = made.lock.engage();
  await made.lock.engage();
  assert.deepEqual(made.calls, []);
  ready(made.guard);
  await first;
  await made.lock.engage();
  assert.equal(made.calls.filter((call) => call === 'engaged').length, 1);

  const broken = lockWith(t, { apply: () => { throw new Error('no kiosk'); } });
  await broken.lock.engage();
  assert.ok(!broken.calls.includes('engaged'));
});

test('a main process that stops while the PC is locked is ended by the watchdog', async (t) => {
  // The dummy stands for the app. This test stands for its main process, and blocks itself.
  const app = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  t.after(() => app.kill());
  const exited = once(app, 'exit', { signal: AbortSignal.timeout(10_000) });
  const lock = new Lock({
    start: () => startWatchdog({ exe: process.execPath, script: join(root, 'src', 'main', 'watchdog.ts'), pid: app.pid!, timeoutMs: 1000 }),
    takeover: { apply() {}, undo() {} },
    letGo: () => {},
    tickMs: 100,
  });
  t.after(() => lock.release());
  lock.pause('screen');
  await lock.engage();
  await sleep(2000);
  assert.equal(app.exitCode ?? app.signalCode, null, 'main beats while the screen cannot');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
  await exited;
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
  await Promise.race([died, sleep(8000, undefined, { ref: false }).then(() => assert.fail('the watchdog stayed'))]);
  await assert.rejects(startWatchdog({ exe: process.execPath, script: join(root, 'missing.ts'), pid: process.pid, timeoutMs: 1000 }));
  await assert.rejects(startWatchdog({ exe: join(root, 'missing.exe'), script, pid: process.pid, timeoutMs: 1000 }));
});

test('a watchdog that is slow the first time is started once more', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'fl-slow-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const script = join(dir, 'slow.cjs');
  // Says nothing the first time it is run.
  await writeFile(script, `const fs = require('node:fs'); const mark = __filename + '.ran';
    if (fs.existsSync(mark)) process.stdout.write('ready\\n'); else fs.writeFileSync(mark, '');
    process.stdin.on('data', () => {}).on('close', () => process.exit(0));`);
  const errors = t.mock.method(console, 'error', () => {});
  const guard = await startWatchdog({ exe: process.execPath, script, pid: process.pid, timeoutMs: 60_000, readyMs: 2000 });
  const gone = new Promise<void>((resolve) => guard.onDeath(resolve));
  assert.equal(errors.mock.callCount(), 1);
  guard.stop();
  await Promise.race([gone, sleep(8000, undefined, { ref: false }).then(() => assert.fail('it stayed'))]);
});

test('calls into the app are refused unless their arguments have the right type and size', () => {
  const long = 'x'.repeat(201);
  assert.deepEqual(checkCall('snapshot', []), []);
  assert.deepEqual(checkCall('answer', ['stop:a:1', ['a', 'b']]), ['stop:a:1', ['a', 'b']]);
  assert.deepEqual(checkCall('answer', ['k', 'x'.repeat(200)]).length, 2);
  checkCall('traced', ['k', true]);
  checkCall('setSettings', [{ minutes: 8 }]);
  checkCall('setSettings', [{ ui: 'tr' }]);
  checkCall('setSettings', [{ ui: 'en' }]);
  for (const ui of ['de', '', null, 1]) assert.throws(() => checkCall('setSettings', [{ ui }]), JSON.stringify(ui));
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
    if (name !== 'keys.ts') assert.doesNotMatch(source, /koffi|SetWindowsHook|\.hold\(/, name);
    assert.doesNotMatch(source, /setKiosk|setAlwaysOnTop|setLoginItemSettings|\.focus\(|moveTop|setFullScreen|kiosk:|alwaysOnTop:|fullscreen:|globalShortcut/i, name);
  }
});
