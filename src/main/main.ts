// The Windows shell: the window, the triggers and the wiring between the service and the lock.
import { app, BrowserWindow, ipcMain, Menu, powerMonitor, screen, type BrowserWindowConstructorOptions } from 'electron';
import { appendFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { uptime } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { format } from 'node:util';
import { readPack } from '../engine/pack.ts';
import type { Pack } from '../shared/types.ts';
import { CALLS, checkCall, fromOwnPage } from './ipc.ts';
import { Lock, modeFrom, PAPER, reveal, setAside, setStartup, SILENT, startWatchdog, takeover } from './lock.ts';
import { AppService, type Host } from './service.ts';
import { Store } from './store.ts';
import { longestIdle, overnightReturn, serviceClock } from './triggers.ts';

const IDLE_POLL_MS = 30_000;
const WATCHDOG_MS = 10_000;
const LOCK_TEST_MS = 20_000;
const LOCK_TEST_HARD_MS = 23_000;
const LOG_LIMIT = 1_000_000;

const mode = modeFrom(process.env);
const lockTest = process.env.FORCELANGUAGE_LOCK_TEST === '1';
const background = process.argv.includes('--background');
const page = join(import.meta.dirname, '..', 'renderer', 'index.html');

// The data folder comes first: the single-instance lock belongs to it.
const data = resolve(process.env.FORCELANGUAGE_DATA || app.getPath('userData'));
mkdirSync(data, { recursive: true });
app.setPath('userData', data);
writeLog(join(data, 'main.log'));

/** Everything printed also goes to a file, which is all there is to read once the app is installed. */
function writeLog(file: string) {
  try {
    if (statSync(file).size > LOG_LIMIT) rmSync(file);
  } catch {
    // There is no log yet.
  }
  for (const stream of [process.stdout, process.stderr]) stream?.on('error', () => {});
  for (const level of ['log', 'error'] as const) {
    const print = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      try {
        appendFileSync(file, `${new Date().toISOString()} ${format(...args)}\n`);
        print(...args);
      } catch {
        // Logging must never break the app.
      }
    };
  }
}

let win: BrowserWindow | undefined;
let lock: Lock | undefined;
let service: AppService | undefined;
/** The window that says why the app could not start. */
let failure: BrowserWindow | undefined;
let pageLoaded = false;
let quitting = false;

// An error in main while locked must not leave the lock standing.
for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(event, (error: unknown) => {
    try {
      lock?.fail('an error in the app');
    } finally {
      console.error(error);
    }
  });
}

if (lockTest) {
  setTimeout(() => {
    try {
      lock?.release();
    } finally {
      console.log('lock test over');
      app.exit(0);
    }
  }, LOCK_TEST_MS);
}

if (mode.offscreen) {
  // Windows would stop drawing a window that no screen shows.
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  app.commandLine.appendSwitch('mute-audio');
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const window = failure ?? win;
    if (!window || argv.includes('--background')) return;
    revive(window);
    reveal(mode, window);
  });
  app.on('before-quit', () => {
    quitting = true;
    lock?.release();
  });
  // The app stays for the next morning. Only the failure window's Close ends it.
  app.on('window-all-closed', () => {});
  void app.whenReady().then(start);
}

function screensEnd() {
  return Math.max(...screen.getAllDisplays().map(({ bounds }) => bounds.x + bounds.width));
}

function newWindow(options: BrowserWindowConstructorOptions): BrowserWindow {
  const asked = mode.dev ? /^(\d+)x(\d+)$/.exec(process.env.FORCELANGUAGE_SIZE ?? '') : null;
  const window = new BrowserWindow({
    width: asked ? Number(asked[1]) : 1440,
    height: asked ? Number(asked[2]) : 860,
    useContentSize: true,
    show: false,
    backgroundColor: PAPER,
    // Off every screen, never focused and without a taskbar button.
    ...(mode.offscreen && { x: screensEnd() + 2000, y: 0, focusable: false, skipTaskbar: true }),
    ...options,
  });
  if (mode.offscreen) window.webContents.setAudioMuted(true);
  window.on('focus', () => console.log('window focused'));
  window.on('show', () => console.log(`window shown at ${JSON.stringify(window.getBounds())}, screens end at x=${screensEnd()}`));
  return window;
}

/** A page that crashed is loaded again before it is shown. */
function revive(window: BrowserWindow) {
  if (window.webContents.isCrashed()) window.webContents.reload();
}

function mainWindow(): BrowserWindow {
  const window = newWindow({
    webPreferences: {
      preload: join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      devTools: mode.dev,
    },
  });
  const contents = window.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // The page may load itself again, and nothing else.
  contents.on('will-navigate', (event) => {
    if (!fromOwnPage(event.url, page)) event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.on('render-process-gone', (_event, details) => lock?.fail(`the screen crashed (${details.reason})`));
  contents.on('preload-error', (_event, _path, error) => {
    console.error(error);
    lock?.fail('the preload script failed');
  });
  contents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
    // -3 is a load that was replaced by another one.
    if (isMainFrame && code !== -3) lock?.fail(`the page failed to load (${description})`);
  });
  window.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    if (!lock?.locked) window.hide();
  });
  // Windows is shutting down or signing out, so the ride waits for next time.
  window.on('session-end', () => void service?.systemEnding());
  return window;
}

/** The lock let go by itself. The window is already free. */
function letGo(reason: string) {
  console.log(`lock released: ${reason}`);
  if (!win) return;
  setAside(mode, win);
  service?.released();
  if (reason === SILENT) {
    // A frozen page would stay frozen.
    win.webContents.forcefullyCrashRenderer();
    win.webContents.reload();
  }
}

const host: Host = {
  showLocked() {
    if (!win || !lock || !pageLoaded) throw new Error('There is no page to lock on');
    console.log('locking');
    revive(win);
    reveal(mode, win);
    const asked = lock;
    void asked.engage().then(() => void (asked.locked && console.log('locked')));
  },
  openPc() {
    console.log('PC opened');
    lock?.release();
    if (win) setAside(mode, win);
  },
  setStartup: (on) => {
    if (!lockTest) setStartup(mode, app, on, app.getAppPath());
  },
  send: (event, data) => {
    if (win && !win.isDestroyed()) win.webContents.send(`event:${event}`, data);
  },
};

async function loadPacks(): Promise<Pack[]> {
  const dir = join(import.meta.dirname, '..', 'packs');
  const packs: Pack[] = [];
  for (const name of await readdir(dir).catch(() => [])) {
    try {
      packs.push(await readPack(join(dir, name)));
    } catch (error) {
      console.error(`Pack ${name}:`, error);
    }
  }
  return packs;
}

async function start() {
  Menu.setApplicationMenu(null);
  const clock = serviceClock(process.env, mode.dev);
  const boot = mode.dev ? Number(process.env.FORCELANGUAGE_BOOT) : 0;
  try {
    service = await AppService.create({
      store: new Store(data),
      packs: await loadPacks(),
      host,
      now: clock.now,
      bootTime: boot > 0 ? boot : Date.now() - uptime() * 1000,
    });
  } catch (error) {
    return showFailure(error as Error);
  }

  win = mainWindow();
  lock = new Lock({
    start: () =>
      startWatchdog({
        exe: process.execPath,
        script: join(import.meta.dirname, 'watchdog.js'),
        pid: process.pid,
        timeoutMs: WATCHDOG_MS,
        ...(lockTest && { hardMs: LOCK_TEST_HARD_MS }),
      }),
    takeover: takeover(mode, { win, screen, Cover: BrowserWindow }),
    letGo,
  });
  answerCalls(win, service);

  try {
    await win.loadURL(pathToFileURL(page).href);
    pageLoaded = true;
  } catch (error) {
    // It stays unlocked: locking would fail, and the service then leaves the PC open for the day.
    console.error(error);
  }

  setInterval(() => {
    clock.advance();
    service!.tick();
  }, clock.intervalMs);
  watchPower(lock, service);
  service.wake();
  if (!lock.locked && !background) reveal(mode, win);
}

/** Every time the PC may have come back to its user, the service decides whether to lock. */
function watchPower(lock: Lock, service: AppService) {
  powerMonitor.on('lock-screen', () => lock.pause('screen'));
  powerMonitor.on('suspend', () => lock.pause('sleep'));
  powerMonitor.on('unlock-screen', () => {
    lock.awake();
    service.wake();
  });
  powerMonitor.on('resume', () => {
    lock.resume('sleep');
    service.wake();
  });
  let away = 0;
  setInterval(() => {
    const idle = powerMonitor.getSystemIdleTime();
    // In case Windows reported a lock or a sleep and not its end.
    if (powerMonitor.getSystemIdleState(60) === 'active') lock.awake();
    // Whether a ride is due is the service's to say.
    if (overnightReturn(away, idle, true)) service.wake();
    away = longestIdle(away, idle);
  }, IDLE_POLL_MS);
}

/** Only the app's own page, in the main window, is answered. */
function answerCalls(window: BrowserWindow, service: AppService) {
  for (const name of Object.keys(CALLS)) {
    ipcMain.handle(name, (event, ...args: unknown[]) => {
      const frame = event.senderFrame;
      if (event.sender !== window.webContents || !frame || frame.parent !== null || !fromOwnPage(frame.url, page)) {
        throw new Error(`Refused call: ${name}`);
      }
      checkCall(name, args);
      if (name === 'alive') return lock?.beat();
      // Input in the window shows that the PC is neither locked nor asleep.
      if (name === 'activity') lock?.awake();
      const method = service[name as keyof AppService] as (...args: unknown[]) => unknown;
      return method.apply(service, args);
    });
  }
}

const escape = (text: string) => text.replace(/[&<>]/g, (sign) => `&#${sign.charCodeAt(0)};`);

/** A plain window with the reason and a way out. Nothing here ever locks. */
function showFailure(error: Error) {
  console.error('ForceLanguage could not start:', error);
  failure = newWindow({ webPreferences: { sandbox: true, backgroundThrottling: false } });
  failure.on('closed', () => app.quit());
  const html = `<!doctype html><meta charset="utf-8"><title>ForceLanguage</title>
<body style="margin:40px;background:${PAPER};color:#1d2b26;font:18px 'Segoe UI',sans-serif">
<h1>ForceLanguage could not start</h1><p>${escape(error.message)}</p>
<button autofocus style="font:inherit;padding:8px 24px" onclick="window.close()">Close</button>`;
  void failure.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  if (!background) reveal(mode, failure);
}
