// Tries the real lock for 20 seconds. This takes over the screen: it is for the person at the computer
// to run, with `npm run lock-test`, never for a test or an agent.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { newState } from '../src/engine/schedule.ts';

const root = join(import.meta.dirname, '..');

console.log(`This locks your screen for 20 seconds, as a real morning would.

  - Every screen is covered. Alt+F4 does nothing.
  - It lets go by itself after 20 seconds. A second process ends the app after 23 seconds if it has not.
  - Ctrl+Alt+Del keeps working. From there you can open Task Manager or sign out.

Please try: Alt+Tab, the Windows key, Alt+F4 and another monitor. Then press Ctrl+Alt+Del and open
Task Manager: it should come to the front, and the lock should stay behind it until you close it.
Also try Ctrl+Shift+Esc. If Task Manager is hidden behind the lock, see whether Alt+Tab or pressing
Ctrl+Shift+Esc again brings it forward, and note what happened.

It starts in 8 seconds. Press Ctrl+C now to stop.`);

execFileSync(process.execPath, [join(root, 'build.mjs')], { cwd: root, stdio: 'inherit' });
await sleep(8000);

// A data folder of its own, set up and with a ride due: your real progress is not touched.
const data = await mkdtemp(join(tmpdir(), 'fl-lock-test-'));
await writeFile(join(data, 'state.json'), JSON.stringify({ ...newState('lock-test'), firstRunDone: true }));

const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(FORCELANGUAGE_|ELECTRON_RUN_AS_NODE$)/i.test(name)));
const electron = createRequire(import.meta.url)('electron') as string;
const app = spawn(electron, [root], { stdio: 'ignore', env: { ...env, FORCELANGUAGE_DATA: data, FORCELANGUAGE_LOCK_TEST: '1' } });
// The last resort, should both of the others fail.
const backstop = setTimeout(() => app.kill(), 30_000);
await new Promise((resolve) => app.on('exit', resolve));
clearTimeout(backstop);

console.log('\nThe lock test is over. What the app noted:\n');
console.log(await readFile(join(data, 'main.log'), 'utf8').catch(() => 'nothing'));
await rm(data, { recursive: true, force: true, maxRetries: 10 }).catch(() => {});
