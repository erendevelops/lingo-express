// What main does when something happens. Electron is only named for its types, so that all of this
// can be tried with stand-ins.
import { copyFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { BrowserWindow, PowerMonitor, WebContents } from 'electron';
import { each, SILENT, type Lock } from './lock.ts';
import type { AppService } from './service.ts';
import type { Ui } from '../shared/types.ts';
import { longestIdle, overnightReturn } from './triggers.ts';

const IDLE_POLL_MS = 30_000;

/**
 * Where the state is kept. Development has a folder of its own, so that it can neither change real
 * progress nor keep the real app from starting.
 */
export function dataDir(env: NodeJS.ProcessEnv, userData: string, dev: boolean): string {
  return resolve(env.LINGO_EXPRESS_DATA || (dev ? `${userData}-dev` : userData));
}

const STATE_FILES = ['state.json', 'state.bak.json'];

/**
 * The folder beside `data` from when the app was called ForceLanguage, while its progress still has to be
 * brought over. Development in its own folder starts afresh, as ever.
 */
export function oldDataDir(env: NodeJS.ProcessEnv, data: string, dev: boolean): string | undefined {
  if (dev && !env.LINGO_EXPRESS_DATA) return undefined;
  const old = join(dirname(data), 'forcelanguage');
  const saved = (dir: string) => STATE_FILES.some((name) => existsSync(join(dir, name)));
  return saved(old) && !saved(data) ? old : undefined;
}

/** Copies the progress. The old folder stays as it is. The state itself is put in place first, and whole. */
export function bringProgress(old: string, data: string): void {
  mkdirSync(data, { recursive: true });
  const found = STATE_FILES.filter((name) => existsSync(join(old, name)));
  for (const name of found) copyFileSync(join(old, name), join(data, `${name}.moving`));
  for (const name of found) renameSync(join(data, `${name}.moving`), join(data, name));
}

export interface LetGo { log(line: string): void; setAside(): void; released(): void; restartPage(): void }

/** The lock let go by itself and the window is free. Whatever fails here, the service hears of it. */
export function letGo(reason: string, o: LetGo): void {
  each(
    () => o.log(`lock released: ${reason}`),
    o.setAside,
    o.released,
    // A frozen page would stay frozen.
    () => void (reason === SILENT && o.restartPage()),
  );
}

export function watchPage(contents: WebContents, lock: Pick<Lock, 'fail'>): void {
  contents.on('render-process-gone', (_event, details) => lock.fail(`the screen crashed (${details.reason})`));
  contents.on('preload-error', (_event, _path, error) => {
    console.error(error);
    lock.fail('the preload script failed');
  });
  contents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
    // -3 is a load that was replaced by another one.
    if (isMainFrame && code !== -3) lock.fail(`the page failed to load (${description})`);
  });
}

/** Windows is shutting down or signing out, so the ride waits for next time. */
export function watchSession(window: BrowserWindow, service: Pick<AppService, 'systemEnding'>): void {
  window.on('session-end', () => void service.systemEnding());
}

/** Every time the PC may have come back to its user, the service decides whether to lock. */
export function watchPower(powerMonitor: PowerMonitor, lock: Pick<Lock, 'pause' | 'resume' | 'awake'>, service: Pick<AppService, 'wake'>): void {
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

/** Asks the copy that runs to end, so that this one takes its place. `npm start` does, to show what it has just built. */
export const REPLACE = '--replace';

export interface SecondLaunch { window: BrowserWindow | undefined; aside: boolean; locked: boolean; show(window: BrowserWindow): void; end(): void }

/** The app was started again while it runs. `again` is a launch that has asked before and waits. */
export function secondLaunch(argv: string[], o: SecondLaunch, again = false): void {
  // A lock is never ended this way, not even while it is out of the way for Task Manager.
  if (argv.includes(REPLACE) && !o.locked) return o.end();
  // While the lock is out of the way for Task Manager, nothing brings its window up.
  if (o.window && !o.aside && !again && !argv.includes('--background')) o.show(o.window);
}

/** The fixed words of the page that says why the app could not start. */
const FAILURE = {
  en: { heading: 'Lingo Express could not start', close: 'Close' },
  tr: { heading: 'Lingo Express açılamadı', close: 'Kapat' },
};

/** What that page says. `original` is the error's own English message, shown after a text that does not word it. */
export function failureText(ui: Ui, message: string): { heading: string; close: string; reason: { lang: Ui; text: string; original?: string } } {
  const words = FAILURE[ui];
  if (ui === 'en') return { ...words, reason: { lang: 'en', text: message } };
  const unread = /^Cannot read (state(?:\.bak)?\.json)$/.exec(message)?.[1];
  if (message === 'No course pack could be loaded') return { ...words, reason: { lang: 'tr', text: 'Hiçbir ders paketi yüklenemedi.' } };
  if (unread) return { ...words, reason: { lang: 'tr', text: `Kayıt dosyası okunamadı: ${unread}` } };
  return { ...words, reason: { lang: 'tr', text: 'Beklenmeyen bir hata oluştu:', original: message } };
}

export interface StartFailure { background: boolean; cleanup(): void; showFailure(error: Error): void; quit(): void }

/**
 * Runs the rest of the start. When it throws, the app must not stay behind unseen with its
 * single-instance lock: it says why in a window, or, started in the background, it ends.
 */
export async function startSafely(start: () => Promise<void>, o: StartFailure): Promise<void> {
  try {
    await start();
  } catch (error) {
    each(o.cleanup);
    console.error('Lingo Express could not start:', error);
    if (o.background) o.quit();
    else o.showFailure(error as Error);
  }
}
