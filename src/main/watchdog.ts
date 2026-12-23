// Runs as its own process (Electron with ELECTRON_RUN_AS_NODE) and ends the app if it hangs while locked.
// Arguments: parentPid timeoutMs [hardMs]. Lines on stdin: 'arm', 'beat', 'disarm'.
// Armed with no 'beat' for timeoutMs, or still armed hardMs after first being armed, it kills the parent.
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { beatCounter } from './triggers.ts';

const [parent, timeoutMs, hardMs] = process.argv.slice(2).map(Number);
// Never saying 'ready' tells the app not to lock.
if (!(Number.isInteger(parent) && parent! > 0 && timeoutMs! > 0)) process.exit(2);

const tickMs = Math.min(500, Math.ceil(timeoutMs! / 10));
const silence = beatCounter(Math.ceil(timeoutMs! / tickMs));
const hard = hardMs! > 0 ? beatCounter(Math.ceil(hardMs! / tickMs)) : undefined;
let armed = false;
let started = false;
let overdue = false;
let killing = false;

/** Ends the app and everything it started, which includes this process. */
function kill() {
  killing = true;
  clearInterval(timer);
  const last = () => {
    try {
      process.kill(parent!);
    } catch {
      // Already gone.
    }
    process.exit(0);
  };
  const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
  execFile(taskkill, ['/PID', String(parent), '/T', '/F'], { windowsHide: true }, (error) => (error ? last() : process.exit(0)));
  setTimeout(last, 5000);
}

const timer = setInterval(() => {
  if (started && hard?.tick()) overdue = true;
  if (armed && (overdue || silence.tick())) kill();
}, tickMs);

createInterface({ input: process.stdin })
  .on('line', (line) => {
    const word = line.trim();
    if (word === 'arm') {
      armed = started = true;
      silence.beat();
    } else if (word === 'beat') silence.beat();
    else if (word === 'disarm') armed = false;
  })
  // The app is gone, or is done with the watchdog.
  .on('close', () => {
    if (!killing) process.exit(0);
  });

process.stdout.write('ready\n');
