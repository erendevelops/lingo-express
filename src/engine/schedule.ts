import type { AppState, DayRecord, Ui } from '../shared/types.ts';

const DAY_START_HOUR = 4;
const SKIPS_PER_WEEK = 2;

const pad = (n: number) => String(n).padStart(2, '0');
const format = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

function parts(key: string): [year: number, month: number, day: number] {
  const [year, month, day] = key.split('-').map(Number) as [number, number, number];
  return [year, month - 1, day];
}

function mondayOf(key: string): string {
  const [year, month, day] = parts(key);
  const sinceMonday = (new Date(year, month, day).getDay() + 6) % 7;
  return format(new Date(year, month, day - sinceMonday));
}

/** Calendar days between two day keys, counted in UTC where every day has 24 hours. */
function daysBetween(from: string, to: string): number {
  return (Date.UTC(...parts(to)) - Date.UTC(...parts(from))) / 86_400_000;
}

/** A day that is partly done, or has no record yet, is still open. */
function isOpen(s: AppState, key: string): boolean {
  const status = s.days[key]?.status;
  return status === undefined || status === 'partial';
}

export function dayKey(at: Date): string {
  const back = at.getHours() < DAY_START_HOUR ? 1 : 0;
  return format(new Date(at.getFullYear(), at.getMonth(), at.getDate() - back));
}

export function weekKey(at: Date): string {
  return mondayOf(dayKey(at));
}

/** The interface language a new install starts in. */
export function uiFor(locale: string): Ui {
  return locale.toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

export function newState(line: string, ui: Ui = 'en'): AppState {
  return {
    version: 1,
    firstRunDone: false,
    line,
    settings: { minutes: 7, startWithWindows: false, sounds: true, ui },
    skipDays: [],
    days: {},
    lines: {},
  };
}

export function skipsLeft(s: AppState, at: Date): number {
  const week = weekKey(at);
  const used = s.skipDays.filter((key) => mondayOf(key) === week).length;
  return Math.max(0, SKIPS_PER_WEEK - used);
}

export function isRideDue(s: AppState, at: Date): boolean {
  return s.firstRunDone && isOpen(s, dayKey(at));
}

export function skipToday(s: AppState, at: Date): AppState {
  const today = dayKey(at);
  if (!isOpen(s, today)) throw new Error('Today is already settled');
  if (skipsLeft(s, at) === 0) throw new Error('No skips left');
  return { ...settleDay(s, at, { status: 'skipped' }), skipDays: [...s.skipDays, today] };
}

export function settleDay(s: AppState, at: Date, rec: DayRecord): AppState {
  return { ...s, days: { ...s.days, [dayKey(at)]: { ...rec } } };
}

export function daysAway(s: AppState, at: Date): number {
  // A day later than today comes from a clock that was wrong, and says nothing about the last ride.
  const today = dayKey(at);
  const done = Object.keys(s.days).filter((key) => key <= today && s.days[key]?.status === 'done').sort();
  const last = done.at(-1);
  return last === undefined ? 0 : Math.max(0, daysBetween(last, dayKey(at)));
}
