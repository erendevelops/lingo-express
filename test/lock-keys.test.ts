// The keyboard hook, tried for real in Electron, with F24, which no keyboard here has and nothing listens to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { kept, windowsKey } from '../src/main/keys.ts';

const DOWN = 0x100;
const UP = 0x101;
const SYSTEM_DOWN = 0x104;

test('both Windows keys are kept when pressed, never when released, and no other key is', () => {
  for (const key of [0x5b, 0x5c]) {
    assert.equal(kept(DOWN, key), true);
    assert.equal(kept(SYSTEM_DOWN, key), true, 'with Alt held');
    assert.equal(kept(UP, key), false);
  }
  // Ctrl, Shift, Alt, Delete, Escape and Tab: the ways to Task Manager stay open.
  for (const key of [0x11, 0xa2, 0x10, 0xa0, 0x12, 0xa4, 0x2e, 0x1b, 0x09, 0x41]) assert.equal(kept(DOWN, key), false);
});

test('let go before it was ever held, nothing happens', () => {
  windowsKey().free();
});

const file = (...parts: string[]) => JSON.stringify(pathToFileURL(join(import.meta.dirname, '..', ...parts)).href);

/** Presses F24 from another program, as Windows would see it from a keyboard, and says if Windows saw it. */
const press = `
import { createRequire } from 'node:module';
const user = createRequire(${file('package.json')})('koffi').load('user32.dll');
const send = user.func('void keybd_event(uint8_t key, uint8_t scan, uint32_t flags, uintptr_t extra)');
const state = user.func('int16_t GetAsyncKeyState(int key)');
const wait = () => new Promise((resolve) => setTimeout(resolve, 150));
send(0x87, 0, 0, 0);
await wait();
const down = state(0x87) < 0;
send(0x87, 0, 2, 0);
await wait();
console.log(down ? 'seen' : 'kept', state(0x87) < 0 ? 'stuck' : 'released');
`;

const main = `
import { app } from 'electron';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { windowsKey } from ${file('src', 'main', 'keys.ts')};
const press = () => new Promise((resolve) => execFile(process.execPath, [join(import.meta.dirname, 'press.mjs')], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }, (error, out) => resolve(error ? String(error) : out.trim())));
// Waited for at the top level, the app would never be ready.
app.whenReady().then(async () => {
  const keys = windowsKey([0x87]);
  const seen = [await press()];
  keys.hold();
  seen.push(await press());
  keys.hold();
  seen.push(await press());
  keys.free();
  seen.push(await press());
  console.log('RESULT ' + JSON.stringify(seen));
  app.exit(0);
});
`;

test('a held key does not reach Windows, and does again once it is let go', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'fl-keys-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  await writeFile(join(dir, 'press.mjs'), press);
  await writeFile(join(dir, 'main.mjs'), main);
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'keys', type: 'module', main: 'main.mjs' }));
  const electron = createRequire(import.meta.url)('electron') as string;
  const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
  const { stdout, stderr } = await promisify(execFile)(electron, [dir, `--user-data-dir=${join(dir, 'data')}`], { env, timeout: 20_000 });
  const result = /RESULT (.*)/.exec(stdout)?.[1];
  assert.deepEqual(result && JSON.parse(result), ['seen released', 'kept released', 'kept released', 'seen released'], stdout + stderr);
});
