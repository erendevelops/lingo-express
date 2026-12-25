// Keeps the state on disk. A damaged or half-written file must never stop the app, so writing
// goes through a temporary file, a backup is kept, and everything read back is checked.
import { copyFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { grade, retrievability } from '../engine/reviews.ts';
import type { AppState, CardState, DayRecord, DayStatus, LineProgress, Settings } from '../shared/types.ts';

const MAX_MINUTES = 10;
const MIN_MINUTES = 5;
const STATUSES: DayStatus[] = ['partial', 'done', 'skipped', 'left-early', 'welcome'];

/** A file held by another program is tried again this often, for about two seconds. */
const RETRY_MS = 100;
const RETRIES = 20;
/** A write that fails is tried again for about half a second before it counts as failed. */
const WRITE_RETRIES = 5;
/** Where the files that could not be used whole are kept. Each is written once and then left alone. */
const DAMAGED = ['', '-2', '-3', '-4', '-5'].map((number) => `state.damaged${number}.json`);

export const clampMinutes = (minutes: number) => Math.min(Math.max(Math.round(minutes), MIN_MINUTES), MAX_MINUTES);

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
/** The entries of an object, without names every object already answers to. */
const entries = (value: unknown) => (isObject(value) ? Object.entries(value).filter(([key]) => !(key in Object.prototype)) : []);
const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);
const count = (value: unknown) => (Number.isSafeInteger(value) && (value as number) > 0 ? (value as number) : 0);
const isAmount = (value: unknown): value is number => Number.isFinite(value) && (value as number) >= 0;

function isDayKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

/** A card is kept only when the scheduler can still work with it. */
function isCard(value: unknown): value is CardState {
  if (!isObject(value) || !isObject(value.data) || typeof value.lastCorrect !== 'boolean') return false;
  const card = value as unknown as CardState;
  const { stability, difficulty, lastReviewAt } = value.data;
  if (![Date.parse(card.due), Date.parse(lastReviewAt as string), stability, difficulty].every(Number.isFinite)) return false;
  if ((stability as number) <= 0) return false;
  try {
    // A wrong answer is always scheduled, so this tries the whole card. It is tried at the card's
    // own time, so that a wrong clock on this PC cannot make a good card look broken.
    const at = new Date(lastReviewAt as string);
    return Number.isFinite(retrievability(card, at)) && Boolean(grade(card, false, at));
  } catch {
    return false;
  }
}

function dayRecord(value: unknown): DayRecord | undefined {
  if (!isObject(value) || !STATUSES.includes(value.status as DayStatus)) return undefined;
  const record: DayRecord = { status: value.status as DayStatus };
  if (isAmount(value.secondsLeft)) record.secondsLeft = Math.min(value.secondsLeft, MAX_MINUTES * 60);
  if (isAmount(value.bootTime)) record.bootTime = value.bootTime;
  if (isAmount(value.uptime)) record.uptime = value.uptime;
  if (value.endedBySystem === true) record.endedBySystem = true;
  return record;
}

function lineProgress(value: Fields): LineProgress {
  return {
    cards: Object.fromEntries(entries(value.cards).filter((entry): entry is [string, CardState] => isCard(entry[1]))),
    stop: count(value.stop),
    step: count(value.step),
    rides: count(value.rides),
    placed: flag(value.placed, false),
  };
}

function settings(value: unknown, fallback: Settings): Settings {
  const saved = isObject(value) ? value : {};
  return {
    minutes: Number.isFinite(saved.minutes) ? clampMinutes(saved.minutes as number) : fallback.minutes,
    startWithWindows: flag(saved.startWithWindows, fallback.startWithWindows),
    sounds: flag(saved.sounds, fallback.sounds),
    // Not the fallback's: a state saved without one belongs to an install that was in English.
    ui: saved.ui === 'tr' ? 'tr' : 'en',
  };
}

/** A file without these was not written by this app, or has lost too much to be worth repairing. */
const isPlausible = (value: unknown): value is Fields =>
  isObject(value) && value.version === 1 && isObject(value.days) && isObject(value.lines) && isObject(value.settings);

/** Whether a place in a line was saved as something that repair has to set back to 0. */
const lostPlace = (line: Fields) =>
  ['stop', 'step', 'rides'].some((key) => line[key] !== undefined && line[key] !== count(line[key]));

/** Names the parts of the file that repair could not keep whole. */
function losses(saved: Fields, state: AppState): string[] {
  const fewer = (before: unknown, after: object) =>
    before !== undefined && (!isObject(before) || Object.keys(before).length > Object.keys(after).length);
  const { skipDays, days, lines } = saved as { skipDays: unknown; days: Fields; lines: Record<string, Fields> };
  return [
    ...(skipDays === undefined || (Array.isArray(skipDays) && skipDays.every(isDayKey)) ? [] : ['skips']),
    ...(fewer(days, state.days) ? ['days'] : []),
    ...(fewer(lines, state.lines) ? ['lines'] : []),
    ...Object.entries(state.lines).flatMap(([id, line]) => [
      ...(fewer(lines[id]!.cards, line.cards) ? [`cards of ${id}`] : []),
      ...(lostPlace(lines[id]!) ? [`place in ${id}`] : []),
    ]),
  ];
}

/** Every field that is missing or wrong takes its value from `fallback`. */
function repair(saved: Fields, fallback: AppState): AppState {
  const { line } = saved;
  return {
    version: 1,
    firstRunDone: flag(saved.firstRunDone, fallback.firstRunDone),
    line: typeof line === 'string' && line !== '' && !(line in Object.prototype) ? line : fallback.line,
    settings: settings(saved.settings, fallback.settings),
    skipDays: Array.isArray(saved.skipDays) ? [...new Set(saved.skipDays.filter(isDayKey))] : [],
    days: Object.fromEntries(entries(saved.days).flatMap(([key, value]) => {
      const record = isDayKey(key) ? dayRecord(value) : undefined;
      return record ? [[key, record]] : [];
    })),
    lines: Object.fromEntries(entries(saved.lines).flatMap(([id, value]) => (isObject(value) ? [[id, lineProgress(value)]] : []))),
  };
}

export class Store {
  #dir: string;
  #saving: Promise<void> = Promise.resolve();
  /** What the last save asked for came to. */
  #newest: Promise<void> = Promise.resolve();
  /** How many saves have been asked for, and how many of them could not wait. */
  #asked = 0;
  #forced = 0;
  #wait: (ms: number) => Promise<unknown>;

  /** `wait` is how the time between two tries passes. */
  constructor(dir: string, wait: (ms: number) => Promise<unknown> = (ms) => setTimeout(ms)) {
    this.#dir = dir;
    this.#wait = wait;
  }

  #path(name: string) {
    return join(this.#dir, name);
  }

  /** The bytes of a file, or nothing when there is no such file. One that stays unreadable is an error. */
  async #read(name: string): Promise<Buffer | undefined> {
    for (let tries = 0; ; tries++) {
      try {
        return await readFile(this.#path(name));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        if (tries === RETRIES) throw new Error(`Cannot read ${name}`, { cause: error });
      }
      await setTimeout(RETRY_MS);
    }
  }

  async #keepCopy(bytes: Buffer): Promise<void> {
    for (const name of DAMAGED) {
      try {
        return await writeFile(this.#path(name), bytes, { flag: 'wx', flush: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        if (bytes.equals(await readFile(this.#path(name)))) return;
      }
    }
    console.error(`There are already ${DAMAGED.length} damaged copies, so no more are kept`);
  }

  /**
   * The saved state, or the backup, or `fallback`. A file that cannot be used whole is kept as a
   * damaged copy. Rejects when a file that is needed cannot be read, so that it is never overwritten.
   */
  async load(fallback: () => AppState): Promise<AppState> {
    for (const name of ['state.json', 'state.bak.json']) {
      const bytes = await this.#read(name);
      if (!bytes) continue;
      let saved: unknown;
      try {
        saved = JSON.parse(bytes.toString('utf8'));
      } catch {
        // Treated as damaged, below.
      }
      if (isPlausible(saved)) {
        const state = repair(saved, fallback());
        const lost = losses(saved, state);
        if (lost.length > 0) {
          console.error(`${name}: could not keep all of ${lost.join(', ')}`);
          await this.#keepCopy(bytes);
        }
        return state;
      }
      console.error(`${name} is damaged`);
      await this.#keepCopy(bytes);
      // Out of the way, so that the next save does not copy it over a good backup.
      await rm(this.#path(name));
    }
    return fallback();
  }

  /**
   * Puts a written temporary file in the place of the state. Nothing else of this program runs between
   * these steps, so whoever looked first at what has been asked for is still right.
   */
  #replace(temporary: string): void {
    try {
      copyFileSync(this.#path('state.json'), this.#path('state.bak.json'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    renameSync(this.#path(temporary), this.#path('state.json'));
  }

  /**
   * Saves before it returns, for when Windows is about to end the process. The steps are those of `save`,
   * with a temporary file of its own. A save that was already under way gives way, and the state is
   * queued too, so that whatever that save had come to, this one ends on top.
   */
  saveNow(s: AppState): void {
    this.#forced++;
    try {
      const text = JSON.stringify(s);
      mkdirSync(this.#dir, { recursive: true });
      writeFileSync(this.#path('state.end.tmp.json'), text, { flush: true });
      this.#replace('state.end.tmp.json');
    } finally {
      // Also when it failed: the saves that gave way then depend on this one.
      this.save(s).catch((error) => console.error('Could not save:', error));
    }
  }

  /**
   * Saves one at a time, in the order asked. A save that fails and has a newer one behind it gives way
   * to that one, and then comes to whatever the newer one comes to.
   */
  save(s: AppState): Promise<void> {
    const text = JSON.stringify(s);
    const asked = ++this.#asked;
    const forced = this.#forced;
    /** Says whether this state was written, and not left to a newer one. */
    const write = async () => {
      await mkdir(this.#dir, { recursive: true });
      await writeFile(this.#path('state.tmp.json'), text, { flush: true });
      // A newer state may be on disk already, and this one must not land on it.
      if (forced !== this.#forced) return false;
      this.#replace('state.tmp.json');
      return true;
    };
    // A virus scanner or a sync program may hold one of the files for a moment.
    const patiently = async () => {
      for (let tries = 0; ; tries++) {
        try {
          return await write();
        } catch (error) {
          if (asked !== this.#asked) return false;
          if (tries === WRITE_RETRIES) throw error;
        }
        await this.#wait(RETRY_MS);
        if (asked !== this.#asked) return false;
      }
    };
    const turn = this.#saving.then(patiently);
    this.#saving = turn.then(() => {}, () => {});
    this.#newest = turn.then((written) => (written ? undefined : this.#newest));
    return this.#newest;
  }
}
