// Every process killed here is one that the test itself started.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';

const script = join(import.meta.dirname, '..', 'src', 'main', 'watchdog.ts');

function start(t: TestContext, args: string[]): ChildProcess {
  const child = spawn(process.execPath, args, { stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => child.kill());
  return child;
}

const dummy = (t: TestContext) => start(t, ['-e', 'setInterval(() => {}, 1000)']);
const running = (child: ChildProcess) => child.exitCode === null && child.signalCode === null;
const exit = async (child: ChildProcess, ms = 8000) => {
  if (running(child)) await once(child, 'exit', { signal: AbortSignal.timeout(ms) });
};

async function watchdog(t: TestContext, pid: number, ...limits: string[]) {
  const child = start(t, [script, String(pid), ...limits]);
  const [line] = (await once(createInterface({ input: child.stdout! }), 'line', { signal: AbortSignal.timeout(8000) })) as [string];
  assert.equal(line, 'ready');
  const say = (word: string) => child.stdin!.write(`${word}\n`);
  return { child, say };
}

test('it leaves the app alone while beats come, and kills it when they stop', async (t) => {
  const app = dummy(t);
  const { child, say } = await watchdog(t, app.pid!, '1000');
  say('arm');
  for (let n = 0; n < 8; n++) {
    await sleep(250);
    say('beat');
  }
  assert.ok(running(app), 'beating');
  const stopped = Date.now();
  await exit(app);
  assert.ok(Date.now() - stopped >= 700, `killed after ${Date.now() - stopped} ms`);
  await exit(child);
});

test('disarmed, it does nothing', async (t) => {
  const app = dummy(t);
  const { child, say } = await watchdog(t, app.pid!, '500');
  await sleep(900);
  say('arm');
  say('disarm');
  await sleep(900);
  assert.ok(running(app));
  assert.ok(running(child));
});

test('it exits when its input closes, without killing anything', async (t) => {
  const app = dummy(t);
  const { child, say } = await watchdog(t, app.pid!, '5000');
  say('arm');
  child.stdin!.end();
  await exit(child);
  assert.ok(running(app));
});

test('a hard limit kills however well the app beats', async (t) => {
  const app = dummy(t);
  const { say } = await watchdog(t, app.pid!, '5000', '1500');
  say('arm');
  const armed = Date.now();
  const beating = setInterval(() => say('beat'), 200);
  t.after(() => clearInterval(beating));
  await exit(app);
  assert.ok(Date.now() - armed >= 1100);
});

test('as a child of the app it watches, it still ends the app and all that the app started', async (t) => {
  // The dummy app starts the watchdog and a child of its own, then falls silent, as a hung main process does.
  const code = `
    const { spawn } = require('node:child_process');
    const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    const dog = spawn(process.execPath, [process.argv[1], String(process.pid), '800'], { stdio: ['pipe', 'pipe', 'inherit'] });
    dog.stdout.once('data', () => { dog.stdin.write('arm\\n'); console.log(other.pid + ' ' + dog.pid); });
    setInterval(() => {}, 1000);`;
  const app = start(t, ['-e', code, script]);
  const [line] = (await once(createInterface({ input: app.stdout! }), 'line', { signal: AbortSignal.timeout(8000) })) as [string];
  const pids = line.split(' ').map(Number);
  const alive = (pid: number) => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  t.after(() => pids.filter(alive).forEach((pid) => process.kill(pid)));
  await exit(app);
  for (let tries = 0; tries < 40 && pids.some(alive); tries++) await sleep(100);
  assert.deepEqual(pids.filter(alive), []);
});
