// The lock. Everything that can take the computer away from its user is in this file, behind `modeFrom`,
// and the order here is fixed: the watchdog first, then the window; on the way out the window first.
// Electron is only named for its types, so that all of this can be tried without it.
import { execFile, spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { BrowserWindow, Screen } from 'electron';
import type { Keys } from './keys.ts';
import { beatCounter } from './triggers.ts';

/** The colour of the other screens while locked. */
export const PAPER = '#edf2ee';
const TICK_MS = 500;
/** Why the lock is let go when the screen sends no beat. */
export const SILENT = 'the screen stopped responding';
/** With this many ticks and no beat from the screen (8 s), the lock is let go. */
const SILENT_TICKS = 16;
/** For each of the two tries at starting the watchdog: a cold sign-in with a virus scan is slow. */
const READY_MS = 7500;
const SEARCH_MS = 1500;
/** Task Manager may start a little after the focus is lost. */
const LOOK_AGAIN_MS = [1000, 3000];
/** How often the lock looks, while it has stepped back, whether Task Manager is still there. */
const STEPPED_BACK_MS = 2000;
/** For as long as the lock is on it also looks this often: Task Manager can open without a blur, or late. */
const PATROL_MS = 5000;
/** Stepped back, the lock comes back after this many searches that say Task Manager is gone, */
const GONE_ANSWERS = 2;
/**
 * or after this many in a row that tell nothing, which is 20 to 35 s: a search can fail for a while on a
 * busy PC, which is when Task Manager is wanted, and one that never works again must not keep the lock away.
 */
const FAILED_ANSWERS = 10;

export interface Mode {
  dev: boolean;
  /** For tests: the window is outside every screen and never takes focus. */
  offscreen: boolean;
  /** Kiosk, on top, taking focus back, holding the Windows key, covers on other screens and the startup entry. */
  takeOver: boolean;
}

/** The one place that decides whether the app may take over the computer. */
export function modeFrom(env: NodeJS.ProcessEnv): Mode {
  const dev = env.LINGO_EXPRESS_DEV === '1';
  return { dev, offscreen: dev && env.LINGO_EXPRESS_OFFSCREEN === '1', takeOver: !dev };
}

// The window

/** Shows the window. In development it never takes focus: `show` and `restore` would both activate it. */
export function reveal(mode: Mode, win: BrowserWindow) {
  if (!mode.takeOver) return win.showInactive();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** Shows the window, unless the lock has stepped back for Task Manager: then nothing may bring it up. */
export function revealUnlessAside(mode: Mode, win: BrowserWindow, aside: boolean | undefined) {
  if (!aside) reveal(mode, win);
}

/** Puts the window out of the way once the PC is open. */
export function setAside(mode: Mode, win: BrowserWindow) {
  // Off-screen it has no taskbar button, and Windows would draw a minimised stub on the screen.
  if (!mode.offscreen && win.isVisible()) win.minimize();
}

/** `program` is what Electron has to be told to run: the project folder, and nothing once the app is installed. */
export function setStartup(mode: Mode, app: Pick<Electron.App, 'setLoginItemSettings'>, on: boolean, program: string[]) {
  if (!mode.takeOver) return;
  // Electron quotes each of these itself. Quoted here as well, the path would not be found.
  app.setLoginItemSettings({ openAtLogin: on, args: [...program, '--background'] });
}

/**
 * Writes the startup entry again, for an app that is to start with Windows: the one that is there can be
 * from an older version, or from before the folder was moved. One turned off in Task Manager stays off.
 */
export function keepStartup(mode: Mode, app: Pick<Electron.App, 'getLoginItemSettings' | 'setLoginItemSettings'>, program: string[]) {
  if (!mode.takeOver) return;
  const enabled = !app.getLoginItemSettings().launchItems.some((item) => !item.enabled);
  app.setLoginItemSettings({ openAtLogin: true, enabled, args: [...program, '--background'] });
}

export interface Takeover {
  apply(): void;
  undo(): void;
  /** Out of the way for Task Manager: nothing may show or raise the window now. */
  readonly aside?: boolean;
}

/** Whether a program with this image name runs. A search that fails or takes too long tells nothing. */
export function processRunning(image: string, tool = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tasklist.exe')): Promise<boolean | undefined> {
  return new Promise((resolve) => {
    execFile(tool, ['/FI', `IMAGENAME eq ${image}`, '/NH'], { windowsHide: true, timeout: SEARCH_MS }, (error, stdout) => {
      resolve(error ? undefined : stdout.toLowerCase().includes(image.toLowerCase()));
    });
  });
}

/** Each step on its own: one that fails must not keep the others from happening. */
export function each(...steps: (() => void)[]) {
  for (const step of steps) {
    try {
      step();
    } catch (error) {
      console.error(error);
    }
  }
}

/**
 * The window part of the lock. Task Manager is the way out in an emergency, so while it runs the lock
 * gets out of the way altogether, whatever Windows would make of the order of the windows.
 */
export function takeover(mode: Mode, o: { win: BrowserWindow; screen: Screen; Cover: typeof BrowserWindow; keys: Keys; taskManagerOpen(): Promise<boolean | undefined> }): Takeover {
  if (!mode.takeOver) return { apply() {}, undo() {}, aside: false };
  const { win, screen, Cover, keys } = o;
  let covers: BrowserWindow[] = [];
  let applied = false;
  /** On top and holding the focus: not before the first look for Task Manager, and not while it runs. */
  let onTop = false;
  let steppedBack = false;
  /** The screens changed while the covers were hidden. */
  let outdated = false;
  /** Changes with every apply and undo, so that an answer from before is not used. */
  let turn = 0;
  let looking = false;
  let again: ReturnType<typeof setTimeout> | undefined;
  const soon = new Set<ReturnType<typeof setTimeout>>();
  let patrol: ReturnType<typeof setInterval> | undefined;
  /** Since it was last seen: the searches that said Task Manager is gone, and those in a row that told nothing. */
  let gone = 0;
  let failed = 0;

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
      if (onTop) blank.setAlwaysOnTop(true, 'screen-saver');
      blank.showInactive();
    }
    outdated = false;
  };
  const restore = () => {
    if (win.isMinimized()) win.restore();
  };
  const hold = () => {
    win.focus();
    win.moveTop();
  };
  /** On top with the focus, after the first look or coming back, in the order of `apply`. */
  const takePlace = () => {
    each(() => keys.hold());
    // A lock that holds its place is left alone, so that nothing disturbs what is being typed.
    if (onTop && win.isFocused()) return;
    const returning = steppedBack;
    onTop = true;
    steppedBack = false;
    clearTimeout(again);
    const coverAgain = () => {
      if (returning && outdated) return cover();
      for (const blank of covers) {
        each(() => void (returning && blank.showInactive()), () => blank.setAlwaysOnTop(true, 'screen-saver'));
      }
    };
    each(restore, () => void (returning && win.setKiosk(true)), () => win.setAlwaysOnTop(true, 'screen-saver'), coverAgain, hold);
  };
  const lookLater = () => {
    clearTimeout(again);
    again = setTimeout(look, STEPPED_BACK_MS);
  };
  const stepBack = () => {
    gone = failed = 0;
    if (!steppedBack) {
      onTop = false;
      // Set first: minimising is heard at once, and must not be undone.
      steppedBack = true;
      each(() => keys.free(), () => win.setKiosk(false), () => win.setAlwaysOnTop(false), () => win.minimize(), ...covers.map((blank) => () => blank.hide()));
    }
    lookLater();
  };
  /** Looks for Task Manager, then takes the lock's place or steps back from it. One look at a time. */
  async function look() {
    if (looking || !applied) return;
    looking = true;
    const asked = turn;
    let running: boolean | undefined;
    try {
      running = await o.taskManagerOpen();
    } catch (error) {
      console.error(error);
    }
    looking = false;
    // The lock was taken off meanwhile, and perhaps put on again, which needs an answer of its own.
    if (asked !== turn) return void look();
    if (running) return stepBack();
    if (steppedBack) {
      if (running === false) {
        gone++;
        failed = 0;
      } else failed++;
      if (gone < GONE_ANSWERS && failed < FAILED_ANSWERS) return lookLater();
    }
    takePlace();
  }

  const onBlur = () => {
    void look();
    for (const ms of LOOK_AGAIN_MS) {
      const timer = setTimeout(() => {
        soon.delete(timer);
        void look();
      }, ms);
      soon.add(timer);
    }
  };
  const onMinimize = () => void (steppedBack || look());
  const onScreens = () => {
    if (steppedBack) {
      outdated = true;
      return;
    }
    each(() => win.setKiosk(false), () => win.setKiosk(true), cover);
    if (onTop) each(hold);
  };
  const onMetrics = (_event?: unknown, _display?: unknown, changed?: string[]) => {
    // Kiosk mode itself changes the work area, which must not start this over.
    if (!changed || changed.some((what) => what !== 'workArea')) onScreens();
  };

  return {
    get aside() {
      return steppedBack;
    },
    apply() {
      applied = true;
      onTop = steppedBack = outdated = false;
      turn++;
      restore();
      win.setKiosk(true);
      cover();
      win.on('blur', onBlur);
      win.on('minimize', onMinimize);
      screen.on('display-added', onScreens);
      screen.on('display-removed', onScreens);
      screen.on('display-metrics-changed', onMetrics);
      // Stepped back, the lock already looks more often than this.
      patrol = setInterval(() => void (steppedBack || look()), PATROL_MS);
      void look();
    },
    undo() {
      if (!applied) return;
      applied = false;
      steppedBack = false;
      turn++;
      clearTimeout(again);
      clearInterval(patrol);
      for (const timer of soon) clearTimeout(timer);
      soon.clear();
      each(
        () => keys.free(),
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

export interface WatchdogOptions { exe: string; script: string; pid: number; timeoutMs: number; hardMs?: number; readyMs?: number }

/** Starts the watchdog process and resolves once it says it is ready. Rejects when two tries both fail. */
export function startWatchdog(o: WatchdogOptions): Promise<Guard> {
  return tryWatchdog(o).catch((error: Error) => {
    console.error(`The watchdog did not start, trying once more: ${error.message}`);
    return tryWatchdog(o);
  });
}

function tryWatchdog(o: WatchdogOptions): Promise<Guard> {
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
    const late = setTimeout(() => failed('it was not ready in time'), o.readyMs ?? READY_MS);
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
  /** The window is locked. */
  engaged?(): void;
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

  get aside() {
    return this.#parts.takeover.aside ?? false;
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
    // Armed from here to the release, also while the PC is locked or asleep.
    guard.arm();
    this.#watch();
    guard.onDeath(() => {
      if (turn === this.#turn) this.fail('the watchdog died');
    });
    if (turn !== this.#turn) return;
    try {
      this.#parts.takeover.apply();
      this.#parts.engaged?.();
    } catch (error) {
      this.fail(`the window could not be locked: ${(error as Error).message}`);
    }
  }

  /**
   * Checks the screen's beats, from zero. While the PC is locked or asleep the screen is not expected
   * to beat, and main beats to the watchdog in its place, so that a main that hangs is still ended.
   */
  #watch() {
    clearInterval(this.#timer);
    const ms = this.#parts.tickMs ?? TICK_MS;
    if (this.#paused.size > 0) {
      this.#timer = setInterval(() => this.#guard?.beat(), ms);
      return;
    }
    this.#silence = beatCounter(this.#parts.silentTicks ?? SILENT_TICKS);
    this.#timer = setInterval(() => {
      if (this.#silence.tick()) this.fail(SILENT);
    }, ms);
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

  /** The PC is locked or asleep: the screen is not expected to beat. */
  pause(why: Pause): void {
    this.#paused.add(why);
    if (this.#guard) this.#watch();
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
