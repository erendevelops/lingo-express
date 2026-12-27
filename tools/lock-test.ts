// Tries the real lock for 30 seconds. This takes over the screen: it is for the person at the computer
// to run, with `npm run lock-test`, never for a test or an agent.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { newState } from '../src/engine/schedule.ts';

const root = join(import.meta.dirname, '..');

console.log(`This locks your screen for 30 seconds, as a real morning would.

  - Every screen is covered. Alt+F4 does nothing.
  - It lets go by itself after 30 seconds. A second process ends the app after 33 seconds if it has not.
  - Ctrl+Alt+Del keeps working. From there you can open Task Manager or sign out.

Please try: Alt+Tab, Alt+F4, another monitor, and the Windows key and Win+Tab, which should do nothing.
While Task Manager is open, and after the lock ends, the Windows key should work again.

Then, early on, press Ctrl+Alt+Del and open Task Manager. Opening Task Manager makes the lock step
out of the way: its window is minimised and other screens are uncovered. Keep Task Manager open for
about 10 seconds, then close it: that brings the lock back, within a few seconds. If the lock ends
instead, or Task Manager cannot be seen, note it; the log printed at the end says why the lock ended.
Ctrl+Shift+Esc should do the same.

Getting ready first. Nothing locks until the countdown is over.`);

execFileSync(process.execPath, [join(root, 'build.mjs')], { cwd: root, stdio: 'inherit' });
// Asking for Electron downloads it when it is missing, which must not delay the lock past the countdown.
const electron = createRequire(import.meta.url)('electron') as string;

console.log('\nIt starts in 8 seconds. Press Ctrl+C now to stop.');
await sleep(8000);

// A data folder of its own, set up and with a ride due: your real progress is not touched.
const data = await mkdtemp(join(tmpdir(), 'fl-lock-test-'));
await writeFile(join(data, 'state.json'), JSON.stringify({ ...newState('lock-test'), firstRunDone: true }));

const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(LINGO_EXPRESS_|ELECTRON_RUN_AS_NODE$)/i.test(name)));
const app = spawn(electron, [root], { stdio: 'ignore', env: { ...env, LINGO_EXPRESS_DATA: data, LINGO_EXPRESS_LOCK_TEST: '1' } });
// The last resort, should both of the others fail.
const backstop = setTimeout(() => app.kill(), 40_000);
await new Promise((resolve) => app.on('exit', resolve));
clearTimeout(backstop);

console.log('\nThe lock test is over. What the app noted:\n');
console.log(await readFile(join(data, 'main.log'), 'utf8').catch(() => 'nothing'));
await rm(data, { recursive: true, force: true, maxRetries: 10 }).catch(() => {});
