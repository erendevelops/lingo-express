// The timing rules behind the app's triggers and checks. No Electron here: main and the watchdog call in.

/** Idle this long, the PC counts as left alone. */
export const AWAY_SECONDS = 3600;
/** Idle for less than this, someone is at the keyboard. */
const HERE_SECONDS = 5;
const MAX_SPEED = 50;

/** The first input after at least an hour away, with a ride still to take. */
export function overnightReturn(prevIdle: number, idle: number, due: boolean): boolean {
  return due && prevIdle >= AWAY_SECONDS && idle < HERE_SECONDS;
}

/**
 * The `prevIdle` for the next poll: the longest idle time since input was last seen. A poll that comes a
 * moment after the first key press then does not forget that the PC was left alone.
 */
export function longestIdle(prevIdle: number, idle: number): number {
  return idle < HERE_SECONDS ? idle : Math.max(prevIdle, idle);
}

/**
 * Counts beats that did not come, in the checker's own ticks and never by the wall clock, so that a
 * sleeping PC does not look like a frozen program. `tick` says whether `limit` ticks passed without a beat.
 */
export function beatCounter(limit: number): { beat(): void; tick(): boolean } {
  let silent = 0;
  return {
    beat: () => void (silent = 0),
    tick: () => ++silent >= limit,
  };
}

/**
 * The time the app service sees. In development it can start elsewhere (FORCELANGUAGE_NOW) and run
 * faster (FORCELANGUAGE_SPEED): the ticks then come more often and each moves it on by one second,
 * because the ride clock does not count longer steps.
 */
export function serviceClock(env: NodeJS.ProcessEnv, dev: boolean, read: () => number = Date.now) {
  const asked = dev ? Number(env.FORCELANGUAGE_SPEED) : 1;
  const speed = asked > 1 ? Math.min(asked, MAX_SPEED) : 1;
  const from = dev ? Date.parse(env.FORCELANGUAGE_NOW ?? '') : NaN;
  const offset = Number.isNaN(from) ? 0 : from - read();
  let fast = read() + offset;
  return {
    intervalMs: Math.round(1000 / speed),
    now: () => new Date(speed === 1 ? read() + offset : fast),
    /** Called once before each tick of the service. */
    advance: () => void (fast += 1000),
  };
}
