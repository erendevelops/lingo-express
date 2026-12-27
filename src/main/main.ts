// The Windows shell: the window, the triggers and the wiring between the service and the lock.
import { app, BrowserWindow, ipcMain, Menu, powerMonitor, screen, session, type BrowserWindowConstructorOptions } from 'electron';
import { appendFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { uptime } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { format } from 'node:util';
import { readCoursePack, type CoursePack } from '../engine/pack.ts';
import { uiFor } from '../engine/schedule.ts';
import { bringProgress, dataDir, failureText, letGo, oldDataDir, REPLACE, secondLaunch, startSafely, watchPage, watchPower, watchSession } from './events.ts';
import { CALLS, checkCall, fromOwnPage } from './ipc.ts';
import { windowsKey } from './keys.ts';
import { keepStartup, Lock, modeFrom, PAPER, processRunning, reveal, revealUnlessAside, setAside, setStartup, startWatchdog, takeover } from './lock.ts';
import { AppService, type Host } from './service.ts';
import { Store } from './store.ts';
import { serviceClock } from './triggers.ts';

const WATCHDOG_MS = 10_000;
const LOCK_TEST_MS = 30_000;
const LOCK_TEST_HARD_MS = 33_000;
const LOG_LIMIT = 1_000_000;
/** How long a copy that is to be replaced has to end. */
const REPLACE_MS = 6000;

const mode = modeFrom(process.env);
const lockTest = process.env.LINGO_EXPRESS_LOCK_TEST === '1';
const background = process.argv.includes('--background');
/** What Electron has to be told to run. An installed app is its own program. */
const program = app.isPackaged ? [] : [app.getAppPath()];
const page = join(import.meta.dirname, '..', 'renderer', 'index.html');

// The name of the startup entry too: the uninstaller looks for it (tools/installer.nsh).
if (app.isPackaged) app.setAppUserModelId('org.lingoexpress.app');

// The data folder comes first: the single-instance lock belongs to it.
let data = dataDir(process.env, app.getPath('userData'), mode.dev);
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
let ticking: ReturnType<typeof setInterval> | undefined;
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
      lock?.fail('the lock test is over');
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

/** Only one copy runs. Started to replace the one that does, this one waits here for it to end. */
function onlyCopy(): boolean {
  if (app.requestSingleInstanceLock()) return true;
  if (!process.argv.includes(REPLACE)) return false;
  console.log('replacing the copy that is running');
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (const end = Date.now() + REPLACE_MS; Date.now() < end; ) {
    // Nothing else may start yet: both copies would write to the same folder.
    Atomics.wait(pause, 0, 0, 200);
    if (app.requestSingleInstanceLock({ again: true })) return true;
  }
  console.log('the copy that is running stays: it is locked, or did not end');
  return false;
}

/**
 * The first start under the new name takes the progress of the old one along. A copy from before the
 * change knows only the old folder's lock, so this one holds that lock first: no two copies run, and
 * nothing is written there any more.
 */
function onlyCopyWithProgress(): boolean {
  const old = oldDataDir(process.env, data, mode.dev);
  if (!old) return onlyCopy();
  app.setPath('userData', old);
  if (!onlyCopy()) return false;
  try {
    bringProgress(old, data);
  } catch (error) {
    // The old folder still has everything, so this run goes on there and the next one tries again.
    console.error('Could not bring the progress over:', error);
    data = old;
    return true;
  }
  console.log(`progress brought over from ${old}`);
  app.releaseSingleInstanceLock();
  app.setPath('userData', data);
  return onlyCopy();
}

if (!onlyCopyWithProgress()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv, _directory, extra) => {
    secondLaunch(argv, {
      window: failure ?? win,
      // The failure window is never locked, so nothing keeps it down.
      aside: !failure && (lock?.aside ?? false),
      show(window) {
        revive(window);
        reveal(mode, window);
      },
      locked: lock?.locked ?? false,
      end() {
        console.log('ending for a new copy');
        app.quit();
      },
    }, (extra as { again?: boolean } | null)?.again === true);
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
  const asked = mode.dev ? /^(\d+)x(\d+)$/.exec(process.env.LINGO_EXPRESS_SIZE ?? '') : null;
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
  // With background throttling off the page cannot tell that nobody sees it, so it is told.
  const report = () => {
    if (!contents.isDestroyed()) contents.send('event:shown', { shown: window.isVisible() && !window.isMinimized() });
  };
  contents.on('did-finish-load', report);
  for (const change of ['show', 'hide', 'minimize', 'restore'] as const) window.on(change as 'show', report);
  window.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    if (!lock?.locked) window.hide();
  });
  return window;
}

/** The lock let go by itself. The window is already free. */
function lockLetGo(reason: string) {
  letGo(reason, {
    log: (line) => console.log(line),
    setAside: () => win && setAside(mode, win),
    released: () => service?.released(),
    restartPage: () => {
      win?.webContents.forcefullyCrashRenderer();
      win?.webContents.reload();
    },
  });
}

const host: Host = {
  showLocked() {
    if (!win || !lock || !pageLoaded) throw new Error('There is no page to lock on');
    console.log('locking');
    revive(win);
    revealUnlessAside(mode, win, lock.aside);
    void lock.engage();
  },
  openPc() {
    console.log('PC opened');
    lock?.release();
    if (win) setAside(mode, win);
  },
  setStartup: (on) => {
    if (!lockTest) setStartup(mode, app, on, program);
  },
  keepStartup: () => {
    if (!lockTest) keepStartup(mode, app, program);
  },
  send: (event, data) => {
    if (win && !win.isDestroyed()) win.webContents.send(`event:${event}`, data);
  },
};

/** The system's language. In development a test names it, so that it does not depend on the PC it runs on. */
const systemLocale = () => (mode.dev ? (process.env.LINGO_EXPRESS_LOCALE ?? 'en') : app.getLocale());

async function loadPacks(): Promise<CoursePack[]> {
  // In development, a test can bring packs of its own.
  const dir = (mode.dev && process.env.LINGO_EXPRESS_PACKS) || join(import.meta.dirname, '..', 'packs');
  const packs: CoursePack[] = [];
  for (const name of await readdir(dir).catch(() => [])) {
    try {
      packs.push(await readCoursePack(join(dir, name), (problem) => console.error(`Pack ${name}:`, problem)));
    } catch (error) {
      console.error(`Pack ${name}:`, error);
    }
  }
  return packs;
}

async function start() {
  Menu.setApplicationMenu(null);
  // Nothing the app uses needs a permission.
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  const clock = serviceClock(process.env, mode.dev);
  const boot = mode.dev ? Number(process.env.LINGO_EXPRESS_BOOT) : 0;
  try {
    service = await AppService.create({
      store: new Store(data),
      packs: await loadPacks(),
      host,
      now: clock.now,
      bootTime: boot > 0 ? boot : Date.now() - uptime() * 1000,
      uptime: () => (boot > 0 ? Date.now() - boot : uptime() * 1000),
      locale: systemLocale(),
    });
  } catch (error) {
    return showFailure(error as Error);
  }
  // Another copy of the app, installed or run from its folder, may have left an entry of its own.
  if (background && !service.startsInBackground) return app.quit();
  service.keepStartup();

  await startSafely(() => openWindow(service!, clock), {
    background,
    cleanup() {
      lock?.release();
      // Locked or not before, the window is now gone and the service must know it.
      service!.released();
      win?.destroy();
      win = lock = undefined;
      clearInterval(ticking);
    },
    showFailure,
    quit: () => app.quit(),
  });
}

async function openWindow(service: AppService, clock: ReturnType<typeof serviceClock>) {
  win = mainWindow();
  watchPage(win.webContents, { fail: (reason) => lock?.fail(reason) });
  watchSession(win, service);
  lock = new Lock({
    start: () =>
      startWatchdog({
        exe: process.execPath,
        script: join(import.meta.dirname, 'watchdog.js'),
        pid: process.pid,
        timeoutMs: WATCHDOG_MS,
        ...(lockTest && { hardMs: LOCK_TEST_HARD_MS }),
      }),
    takeover: takeover(mode, { win, screen, Cover: BrowserWindow, keys: windowsKey(), taskManagerOpen: () => processRunning('Taskmgr.exe') }),
    engaged: () => console.log('locked'),
    letGo: lockLetGo,
  });
  answerCalls(win, service);

  try {
    await win.loadURL(pathToFileURL(page).href);
    pageLoaded = true;
  } catch (error) {
    // It stays unlocked: locking would fail, and the service then leaves the PC open for the day.
    console.error(error);
  }

  ticking = setInterval(() => {
    clock.advance();
    service.tick();
  }, clock.intervalMs);
  watchPower(powerMonitor, lock, service);
  service.wake();
  if (!lock.locked && !background) reveal(mode, win);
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

/**
 * A plain window with the reason and a way out. Nothing here ever locks. It is shown also when the app
 * was started in the background: unseen, the process would stay and keep its single-instance lock.
 */
function showFailure(error: Error) {
  console.error('Lingo Express could not start:', error);
  failure = newWindow({ webPreferences: { sandbox: true, backgroundThrottling: false } });
  failure.on('closed', () => app.quit());
  const ui = uiFor(systemLocale());
  // There is no state to ask, so the system's language is used.
  const { heading, close, reason } = failureText(ui, error.message);
  const original = reason.original === undefined ? '' : ` <span lang="en">${escape(reason.original)}</span>`;
  const html = `<!doctype html><html lang="${ui}"><meta charset="utf-8"><title>Lingo Express</title>
<body style="margin:40px;background:${PAPER};color:#1d2b26;font:18px 'Segoe UI',sans-serif">
<h1>${heading}</h1><p lang="${reason.lang}">${escape(reason.text)}${original}</p>
<button autofocus style="font:inherit;padding:8px 24px" onclick="window.close()">${close}</button>`;
  void failure.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  reveal(mode, failure);
}
