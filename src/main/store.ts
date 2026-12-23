// Keeps the state on disk. A damaged or half-written file must never stop the app, so writing
// goes through a temporary file, a backup is kept, and everything read back is checked.
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { grade, retrievability } from '../engine/reviews.ts';
import type { AppState, CardState, DayRecord, DayStatus, LineProgress, Settings } from '../shared/types.ts';

const MAX_MINUTES = 10;
const MIN_MINUTES = 5;
const STATUSES: DayStatus[] = ['partial', 'done', 'skipped', 'left-early', 'welcome'];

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
    // A wrong answer is always scheduled, so this tries the whole card.
    return Number.isFinite(retrievability(card, new Date())) && Boolean(grade(card, false, new Date()));
  } catch {
    return false;
  }
}

function dayRecord(value: unknown): DayRecord | undefined {
  if (!isObject(value) || !STATUSES.includes(value.status as DayStatus)) return undefined;
  const record: DayRecord = { status: value.status as DayStatus };
  if (isAmount(value.secondsLeft)) record.secondsLeft = Math.min(value.secondsLeft, MAX_MINUTES * 60);
  if (isAmount(value.bootTime)) record.bootTime = value.bootTime;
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
  };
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

  constructor(dir: string) {
    this.#dir = dir;
  }

  #path(name: string) {
    return join(this.#dir, name);
  }

  /** The saved state, or the backup, or `fallback`. A damaged file is kept as state.damaged.json. */
  async load(fallback: () => AppState): Promise<AppState> {
    let keptDamaged = false;
    for (const name of ['state.json', 'state.bak.json']) {
      let text: string;
      try {
        text = await readFile(this.#path(name), 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error(`Cannot read ${name}:`, error);
        continue;
      }
      try {
        const saved: unknown = JSON.parse(text);
        if (isObject(saved)) return repair(saved, fallback());
      } catch {
        // Treated as damaged, below.
      }
      console.error(`${name} is damaged`);
      if (!keptDamaged) {
        keptDamaged = true;
        await rename(this.#path(name), this.#path('state.damaged.json')).catch(console.error);
      }
    }
    return fallback();
  }

  /** Saves one at a time, in the order asked. */
  save(s: AppState): Promise<void> {
    const text = JSON.stringify(s);
    const write = async () => {
      await mkdir(this.#dir, { recursive: true });
      await writeFile(this.#path('state.tmp.json'), text, { flush: true });
      await copyFile(this.#path('state.json'), this.#path('state.bak.json')).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
      await rename(this.#path('state.tmp.json'), this.#path('state.json'));
    };
    this.#saving = this.#saving.catch(() => {}).then(write);
    return this.#saving;
  }
}
