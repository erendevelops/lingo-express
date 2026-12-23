// The lock. Everything that can take the computer away from its user is in this file, behind `modeFrom`,
// and the order here is fixed: the watchdog first, then the window; on the way out the window first.
// Electron is only named for its types, so that all of this can be tried without it.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { BrowserWindow, Screen } from 'electron';
import { beatCounter } from './triggers.ts';

/** The colour of the other screens while locked. */
export const PAPER = '#edf2ee';
const TICK_MS = 500;
/** Why the lock is let go when the screen sends no beat. */
export const SILENT = 'the screen stopped responding';
/** With this many ticks and no beat from the screen (8 s), the lock is let go. */
const SILENT_TICKS = 16;
const READY_MS = 5000;

export interface Mode {
  dev: boolean;
  /** For tests: the window is outside every screen and never takes focus. */
  offscreen: boolean;
  /** Kiosk, on top, taking focus back, covers on other screens and the startup entry. */
  takeOver: boolean;
}

/** The one place that decides whether the app may take over the computer. */
export function modeFrom(env: NodeJS.ProcessEnv): Mode {
  const dev = env.FORCELANGUAGE_DEV === '1';
  return { dev, offscreen: dev && env.FORCELANGUAGE_OFFSCREEN === '1', takeOver: !dev };
}

// The window

/** Shows the window. In development it never takes focus: `show` and `restore` would both activate it. */
export function reveal(mode: Mode, win: BrowserWindow) {
  if (!mode.takeOver) return win.showInactive();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** Puts the window out of the way once the PC is open. */
export function setAside(mode: Mode, win: BrowserWindow) {
  // Off-screen it has no taskbar button, and Windows would draw a minimised stub on the screen.
  if (!mode.offscreen && win.isVisible()) win.minimize();
}

export function setStartup(mode: Mode, app: Pick<Electron.App, 'setLoginItemSettings'>, on: boolean, appPath: string) {
  if (!mode.takeOver) return;
  // Windows splits the command line at spaces, so the path is quoted.
  app.setLoginItemSettings({ openAtLogin: on, args: [`"${appPath}"`, '--background'] });
}

export interface Takeover { apply(): void; undo(): void }

/** Each step on its own: one that fails must not keep the others from happening. */
function each(...steps: (() => void)[]) {
  for (const step of steps) {
    try {
      step();
    } catch (error) {
      console.error(error);
    }
  }
}

export function takeover(mode: Mode, o: { win: BrowserWindow; screen: Screen; Cover: typeof BrowserWindow }): Takeover {
  if (!mode.takeOver) return { apply() {}, undo() {} };
  const { win, screen, Cover } = o;
  let covers: BrowserWindow[] = [];
  let applied = false;

  const uncover = () => {
    for (const cover of covers.splice(0)) each(() => cover.isDestroyed() || cover.destroy());
  };
  /** Plain paper on every screen but the one the window is on. */
  const cover = () => {
    uncover();
    const main = screen.getDisplayMatching(win.getBounds()).id;
    for (const { id, bounds } of screen.getAllDisplays()) {
      if (id === main) continue;
      const blank = new Cover({
        ...bounds, frame: false, show: false, focusable: false, skipTaskbar: true, closable: false,
        movable: false, resizable: false, minimizable: false, enableLargerThanScreen: true, backgroundColor: PAPER,
      });
      covers.push(blank);
      // Again, because a screen with another scale can change the size at creation.
      blank.setBounds(bounds);
      blank.setAlwaysOnTop(true, 'screen-saver');
      blank.showInactive();
    }
  };
  const hold = () => {
    win.focus();
    win.moveTop();
  };
  const onBlur = () => each(hold);
  const onMinimize = () => each(() => win.restore(), hold);
  const onScreens = () => each(() => win.setKiosk(false), () => win.setKiosk(true), cover, hold);
  const onMetrics = (_event?: unknown, _display?: unknown, changed?: string[]) => {
    // Kiosk mode itself changes the work area, which must not start this over.
    if (!changed || changed.some((what) => what !== 'workArea')) onScreens();
  };

  return {
    apply() {
      applied = true;
      win.setKiosk(true);
      win.setAlwaysOnTop(true, 'screen-saver');
      cover();
      hold();
      win.on('blur', onBlur);
      win.on('minimize', onMinimize);
      screen.on('display-added', onScreens);
      screen.on('display-removed', onScreens);
      screen.on('display-metrics-changed', onMetrics);
    },
    undo() {
      if (!applied) return;
      applied = false;
      each(
        () => win.removeListener('blur', onBlur),
        () => win.removeListener('minimize', onMinimize),
        () => screen.removeListener('display-added', onScreens),
        () => screen.removeListener('display-removed', onScreens),
        () => screen.removeListener('display-metrics-changed', onMetrics),
        () => win.setKiosk(false),
        () => win.setAlwaysOnTop(false),
        uncover,
      );
    },
  };
}

// The watchdog

export interface Guard { arm(): void; beat(): void; disarm(): void; stop(): void; onDeath(fn: () => void): void }

/** Starts the watchdog process and resolves once it says it is ready. Rejects when it cannot be started. */
export function startWatchdog(o: { exe: string; script: string; pid: number; timeoutMs: number; hardMs?: number }): Promise<Guard> {
  return new Promise((resolve, reject) => {
    const args = [o.script, String(o.pid), String(o.timeoutMs), ...(o.hardMs ? [String(o.hardMs)] : [])];
    const child = spawn(o.exe, args, { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let gone = false;
    let death = () => {};
    const failed = (why: string) => {
      clearTimeout(late);
      gone = true;
      child.kill();
      reject(new Error(why));
      death();
    };
    const late = setTimeout(() => failed('it was not ready in time'), READY_MS);
    child.on('error', (error) => failed(error.message));
    child.on('exit', (code) => failed(`it ended with code ${code}`));
    child.stdin!.on('error', () => {});
    const say = (word: string) => void (child.stdin!.writable && child.stdin!.write(`${word}\n`));
    createInterface({ input: child.stdout! }).once('line', (line) => {
      if (line !== 'ready') return failed(`it said ${line}`);
      clearTimeout(late);
      console.log(`watchdog ready, pid ${child.pid}`);
      resolve({
        arm: () => say('arm'),
        beat: () => say('beat'),
        disarm: () => say('disarm'),
        stop: () => void child.stdin!.end(),
        onDeath: (fn) => (gone ? fn() : void (death = fn)),
      });
    });
  });
}

// The two together

export type Pause = 'screen' | 'sleep';

export interface LockParts {
  start(): Promise<Guard>;
  takeover: Takeover;
  /** The lock has let go by itself. The window is already free when this is called. */
  letGo(reason: string): void;
  tickMs?: number;
  silentTicks?: number;
}

export class Lock {
  #parts: LockParts;
  #locked = false;
  /** Changes with every lock and release, so that a late watchdog can see that its lock is over. */
  #turn = 0;
  #guard: Guard | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  #silence = beatCounter(SILENT_TICKS);
  #paused = new Set<Pause>();

  constructor(parts: LockParts) {
    this.#parts = parts;
  }

  /** True from the moment the lock is asked for until it is released. */
  get locked() {
    return this.#locked;
  }

  async engage(): Promise<void> {
    if (this.#locked) return;
    this.#locked = true;
    const turn = ++this.#turn;
    let guard: Guard;
    try {
      guard = await this.#parts.start();
    } catch (error) {
      if (turn === this.#turn) this.fail(`the watchdog could not start: ${(error as Error).message}`);
      return;
    }
    if (turn !== this.#turn) return guard.stop();
    this.#guard = guard;
    this.#watch();
    guard.onDeath(() => {
      if (turn === this.#turn) this.fail('the watchdog died');
    });
    if (turn !== this.#turn) return;
    try {
      this.#parts.takeover.apply();
    } catch (error) {
      this.fail(`the window could not be locked: ${(error as Error).message}`);
    }
  }

  /** Starts, or after a pause restarts, both checks from zero. */
  #watch() {
    clearInterval(this.#timer);
    if (this.#paused.size > 0) return;
    this.#silence = beatCounter(this.#parts.silentTicks ?? SILENT_TICKS);
    this.#timer = setInterval(() => {
      if (this.#silence.tick()) this.fail(SILENT);
    }, this.#parts.tickMs ?? TICK_MS);
    this.#guard?.arm();
  }

  release(): void {
    this.#turn++;
    this.#locked = false;
    clearInterval(this.#timer);
    const guard = this.#guard;
    this.#guard = undefined;
    each(() => this.#parts.takeover.undo(), () => guard?.disarm(), () => guard?.stop());
  }

  /** Something is wrong: let go of the computer, then say so. */
  fail(reason: string): void {
    if (!this.#locked) return;
    this.release();
    this.#parts.letGo(reason);
  }

  beat(): void {
    this.#silence.beat();
    this.#guard?.beat();
  }

  /** The PC is locked or asleep: nothing is expected to beat. */
  pause(why: Pause): void {
    this.#paused.add(why);
    if (!this.#guard) return;
    clearInterval(this.#timer);
    this.#guard.disarm();
  }

  resume(why: Pause): void {
    if (this.#paused.delete(why) && this.#paused.size === 0 && this.#guard) this.#watch();
  }

  /** Someone is using the PC, so it is neither locked nor asleep, whatever was or was not reported. */
  awake(): void {
    this.resume('screen');
    this.resume('sleep');
  }
}
