// What main does when something happens, tried with stand-ins for Electron.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { bringProgress, dataDir, failureText, letGo, oldDataDir, startSafely, watchPage, watchPower, watchSession } from '../src/main/events.ts';
import { SILENT } from '../src/main/lock.ts';

test('the data folder is the given one, else the app\'s own, and development has its own', () => {
  const own = join('C:\\Users\\a', 'lingo-express');
  assert.equal(dataDir({}, own, false), resolve(own));
  assert.equal(dataDir({}, own, true), resolve(`${own}-dev`));
  assert.equal(dataDir({ LINGO_EXPRESS_DATA: 'C:\\data' }, own, true), resolve('C:\\data'));
  assert.equal(dataDir({ LINGO_EXPRESS_DATA: 'C:\\data' }, own, false), resolve('C:\\data'));
});

test('progress from under the old name is brought over once, and the old folder stays', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'lingo-express-move-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const [old, data] = [join(root, 'forcelanguage'), join(root, 'lingo-express')];
  const env = { LINGO_EXPRESS_DATA: data };
  assert.equal(oldDataDir({}, data, false), undefined);
  mkdirSync(old);
  assert.equal(oldDataDir({}, data, false), undefined);
  writeFileSync(join(old, 'state.json'), 'new');
  writeFileSync(join(old, 'state.bak.json'), 'older');
  assert.equal(oldDataDir({}, data, false), old);
  assert.equal(oldDataDir(env, data, true), old);
  assert.equal(oldDataDir({}, data, true), undefined);

  bringProgress(old, data);
  assert.equal(readFileSync(join(data, 'state.json'), 'utf8'), 'new');
  assert.equal(readFileSync(join(data, 'state.bak.json'), 'utf8'), 'older');
  assert.ok(existsSync(join(old, 'state.json')));
  assert.equal(oldDataDir({}, data, false), undefined);
});

for (const broken of [[], ['log'], ['setAside'], ['restartPage'], ['log', 'setAside', 'restartPage']]) {
  test(`letting go tells the service even when this fails: ${broken.join(', ') || 'nothing'}`, (t) => {
    t.mock.method(console, 'error', () => {});
    const calls: string[] = [];
    const step = (name: string) => () => {
      calls.push(name);
      if (broken.includes(name)) throw new Error(name);
    };
    letGo(SILENT, { log: step('log'), setAside: step('setAside'), released: step('released'), restartPage: step('restartPage') });
    assert.deepEqual(calls, ['log', 'setAside', 'released', 'restartPage']);
  });
}

test('only a frozen page is restarted', () => {
  const calls: string[] = [];
  letGo('the screen crashed', { log: () => {}, setAside: () => {}, released: () => void calls.push('released'), restartPage: () => void calls.push('restart') });
  assert.deepEqual(calls, ['released']);
});

test('a page that crashes, fails to load or loses its preload script lets the lock go', (t) => {
  t.mock.method(console, 'error', () => {});
  const contents = new EventEmitter();
  const reasons: string[] = [];
  watchPage(contents as never, { fail: (reason) => void reasons.push(reason) });
  contents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'file:', true);
  contents.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', 'file:', false);
  assert.deepEqual(reasons, [], 'a replaced load and a frame are no failure');
  contents.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', 'file:', true);
  contents.emit('render-process-gone', {}, { reason: 'killed' });
  contents.emit('preload-error', {}, 'preload.cjs', new Error('bad'));
  assert.deepEqual(reasons, ['the page failed to load (ERR_FILE_NOT_FOUND)', 'the screen crashed (killed)', 'the preload script failed']);
});

test('when Windows ends the session the service is told at once', () => {
  const window = new EventEmitter();
  let told = 0;
  watchSession(window as never, { systemEnding: async () => void told++ });
  window.emit('session-end', {});
  assert.equal(told, 1);
});

test('power events pause the checks and wake the service, and so does a return after a night away', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const calls: string[] = [];
  const power = Object.assign(new EventEmitter(), {
    idle: 0,
    idleState: 'idle',
    getSystemIdleTime: () => power.idle,
    getSystemIdleState: () => power.idleState,
  });
  const lock = {
    pause: (why: string) => void calls.push(`pause ${why}`),
    resume: (why: string) => void calls.push(`resume ${why}`),
    awake: () => void calls.push('awake'),
  };
  watchPower(power as never, lock, { wake: () => void calls.push('wake') });
  for (const event of ['lock-screen', 'suspend', 'resume', 'unlock-screen']) power.emit(event);
  assert.deepEqual(calls, ['pause screen', 'pause sleep', 'resume sleep', 'wake', 'awake', 'wake']);

  calls.length = 0;
  power.idle = 4000;
  t.mock.timers.tick(30_000);
  assert.deepEqual(calls, []);
  power.idle = 20;
  t.mock.timers.tick(30_000);
  power.idle = 1;
  power.idleState = 'active';
  t.mock.timers.tick(30_000);
  assert.deepEqual(calls, ['awake', 'wake']);
});

test('a start that fails after the service is made shows why, or quits when it is in the background', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const [background, expected] of [[false, ['cleanup', 'show no window']], [true, ['cleanup', 'quit']]] as const) {
    const calls: string[] = [];
    await startSafely(async () => { throw new Error('no window'); }, {
      background,
      cleanup: () => void calls.push('cleanup'),
      showFailure: (error) => void calls.push(`show ${error.message}`),
      quit: () => void calls.push('quit'),
    });
    assert.deepEqual(calls, expected);
  }
  const calls: string[] = [];
  const o = { background: false, cleanup: () => void calls.push('cleanup'), showFailure: () => void calls.push('show'), quit: () => {} };
  await startSafely(async () => {}, o);
  assert.deepEqual(calls, []);
  await startSafely(async () => { throw new Error('x'); }, { ...o, cleanup: () => { throw new Error('y'); } });
  assert.deepEqual(calls, ['show'], 'a failing cleanup does not hide the reason');
});

test('the page that says why the app cannot start words the reason in its language', () => {
  const english = failureText('en', 'Cannot read state.json');
  assert.deepEqual(english, { heading: 'Lingo Express could not start', close: 'Close', reason: { lang: 'en', text: 'Cannot read state.json' } });
  const turkish = (message: string) => failureText('tr', message);
  assert.deepEqual([turkish('x').heading, turkish('x').close], ['Lingo Express açılamadı', 'Kapat']);
  assert.deepEqual(turkish('No course pack could be loaded').reason, { lang: 'tr', text: 'Hiçbir ders paketi yüklenemedi.' });
  for (const name of ['state.json', 'state.bak.json']) {
    assert.deepEqual(turkish(`Cannot read ${name}`).reason, { lang: 'tr', text: `Kayıt dosyası okunamadı: ${name}` });
  }
  for (const message of ['EPERM: not permitted', 'Cannot read properties of undefined']) {
    assert.deepEqual(turkish(message).reason, { lang: 'tr', text: 'Beklenmeyen bir hata oluştu:', original: message });
  }
});
