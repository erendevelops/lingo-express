// Turns a learner's progress through a pack into the steps of a ride.
import type { Item, LineProgress, Pack, RideStep, Step, StepType, Stop } from '../shared/types.ts';
import { allStops } from './pack.ts';
import { dueItems, retrievability } from './reviews.ts';

/** `extra` marks a ride after the day's own: it practises, and leaves the course where it is. */
export interface RideContext { pack: Pack; progress: LineProgress; minutes: number; daysAway: number; at: Date; extra?: boolean }

const SECONDS_PER_REVIEW = 15;
const LONG_ABSENCE_DAYS = 4;
const RUSTY_COUNT = 10;
const PRACTICE_COUNT = 8;
const OPTION_COUNT = 4;
const GROUPS: Record<StepType, string> = { recognise: 'Recognise', trace: 'Write', build: 'Build', read: 'Read', meaning: 'Meaning', order: 'Word Order' };

export function newProgress(): LineProgress {
  return { cards: {}, stop: 0, step: 0, rides: 0, placed: false };
}

/** Reviews take at most half of a ride. */
export function reviewCap(minutes: number): number {
  return Math.floor((minutes * 60) / 2 / SECONDS_PER_REVIEW);
}

/** What a pack's stops say about its items. */
export function courseOf(pack: Pack) {
  const stops = allStops(pack);
  const stepped = new Set(stops.flatMap((stop) => stop.steps.map((step) => step.item)));
  return {
    stops,
    /** An item without any step is only ever shown: it is not reviewed, offered or given a card. */
    askable: (id: string) => stepped.has(id),
    stopOf: (id: string) => stops.findIndex((stop) => stop.items.includes(id)),
  };
}
type Course = ReturnType<typeof courseOf>;

const clamp = (value: number, max: number) => Math.min(Math.max(Math.trunc(value) || 0, 0), max);

/** Saved progress may not fit a changed pack, so it is taken as the nearest position there is. */
function position(course: Course, progress: LineProgress) {
  const stop = clamp(progress.stop, course.stops.length);
  const current = course.stops[stop];
  return { stop, step: current ? clamp(progress.step, current.steps.length - 1) : 0 };
}

/** The items shown along with a step: those before it in the stop that no step would ever show, and its own. */
function shownWith(course: Course, stop: Stop, id: string): string[] {
  return [...stop.items.slice(0, Math.max(0, stop.items.indexOf(id))).filter((each) => !course.askable(each)), id];
}

/** Items already taught: those with a card, and those of the current stop before the current step. */
function knownItems(c: RideContext, course: Course): Set<string> {
  const { stop, step } = position(course, c.progress);
  const current = course.stops[stop];
  const taken = current ? current.steps.slice(0, step).flatMap((each) => shownWith(course, current, each.item)) : [];
  return new Set([...Object.keys(c.progress.cards), ...taken].filter((id) => Object.hasOwn(c.pack.items, id)));
}

/** A seeded shuffle, so that a step looks the same every time it is built. */
export function shuffle<T>(list: readonly T[], seed: string): T[] {
  // FNV-1a turns the text into a number, and mulberry32 draws from it.
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.codePointAt(0)!, 16777619);
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** The right answer and up to three others of the same kind, preferring those it is confused with. */
export function optionsFor(pack: Pack, course: Course, step: Step, stop: number, known: ReadonlySet<string>, key: string): string[] {
  const field = step.type === 'recognise' ? 'reading' : 'meaning';
  const item = pack.items[step.item]!;
  const picked = new Set([item[field]]);
  const add = (candidates: Item[], upTo: number) => {
    for (const each of candidates) {
      if (picked.size >= upTo) return;
      if (course.askable(each.id)) picked.add(each[field]);
    }
  };
  const items = (ids: Iterable<string>) => [...ids].map((id) => pack.items[id]!);
  const sameKind = (each: Item) => each.kind === item.kind;

  const taught = shuffle(items(known).filter(sameKind), key);
  const confused = (each: Item) => item.confuse !== undefined && Object.hasOwn(item.confuse, each.reading);
  add([...taught.filter(confused), ...taught], OPTION_COUNT);
  add(shuffle(items(course.stops[stop]?.items ?? []).filter(sameKind), key), OPTION_COUNT);
  // A choice needs two options; only then are items from further on used.
  const all = items(course.stops.flatMap((each) => each.items));
  add([...all.filter(sameKind), ...all], 2);
  return shuffle([...picked], key);
}

interface Draft { step: Step; key: string; group: string; review: boolean; stop: number }

/** Adds to each draft what depends on the steps before it: what to introduce, and the options. */
function complete(c: RideContext, course: Course, drafts: Draft[]): RideStep[] {
  const known = knownItems(c, course);
  const shown = new Set<string>();
  return drafts.map(({ step, key, group, review, stop }) => {
    let introduce: string[] = [];
    if (!review) {
      introduce = shownWith(course, course.stops[stop]!, step.item).filter((id) =>
        !shown.has(id) && (id === step.item ? !Object.hasOwn(c.progress.cards, id) : !known.has(id)));
    }
    for (const id of [...introduce, step.item]) {
      shown.add(id);
      known.add(id);
    }
    const ride: RideStep = { ...step, key, group, review, introduce };
    if (step.type === 'recognise' || step.type === 'meaning') ride.options = optionsFor(c.pack, course, step, stop, known, key);
    return ride;
  });
}

/** The question asked when an item is reviewed. `index` makes words alternate between two kinds. */
function reviewStep(c: RideContext, course: Course, id: string, index: number): Step {
  const { kind } = c.pack.items[id]!;
  if (kind === 'character') return { type: 'recognise', item: id };
  if (kind === 'word' && index % 2 === 1) {
    const taught = course.stops.slice(0, position(course, c.progress).stop + 1);
    const reads = taught.flatMap((stop) => stop.steps).filter((step) => step.type === 'read' && step.item === id);
    const read = reads.find((step) => step.ask === 'reading') ?? reads[0];
    if (read) return { type: 'read', item: id, ask: read.ask };
  }
  return { type: 'meaning', item: id };
}

function reviewDrafts(c: RideContext, course: Course, ids: string[], key: (id: string) => string): Draft[] {
  return ids.map((id, index) => ({ step: reviewStep(c, course, id, index), key: key(id), group: 'Review', review: true, stop: course.stopOf(id) }));
}

function stopDrafts(c: RideContext, course: Course): Draft[] {
  const at = position(course, c.progress);
  const stop = course.stops[at.stop];
  if (!stop) return [];
  return stop.steps.slice(at.step).map((step, index) =>
    ({ step, key: `stop:${stop.id}:${at.step + index}`, group: GROUPS[step.type], review: false, stop: at.stop }));
}

/** The taught items that are remembered least, those never answered first. */
function weakest(c: RideContext, course: Course, count: number): string[] {
  const { cards } = c.progress;
  const remembered = (id: string) => (Object.hasOwn(cards, id) ? retrievability(cards[id]!, c.at) : 0);
  return [...knownItems(c, course)]
    .filter(course.askable)
    .map((id) => ({ id, remembered: remembered(id) }))
    .sort((a, b) => a.remembered - b.remembered)
    .slice(0, count)
    .map(({ id }) => id);
}

/** More of the weakest items, not starting with the one just answered. */
function practice(c: RideContext, course: Course, last?: string): RideStep[] {
  const ids = weakest(c, course, PRACTICE_COUNT);
  if (ids.length > 1 && ids[0] === last) [ids[0], ids[1]] = [ids[1]!, ids[0]!];
  // The time keeps keys apart when practice is asked for more than once in a ride.
  return complete(c, course, reviewDrafts(c, course, ids, (id) => `practice:${c.at.getTime()}:${id}`));
}

/** A long absence means reviews only, unless so little is known that one item would repeat. */
function reviewsOnly(c: RideContext, course: Course): boolean {
  return c.daysAway >= LONG_ABSENCE_DAYS && weakest(c, course, 2).length === 2;
}

/** Practice, or the stop when nothing has been learnt to practise, so that a ride is never empty. */
function practiceOrStop(c: RideContext, course: Course, last?: string): RideStep[] {
  const steps = practice(c, course, last);
  return steps.length > 0 ? steps : complete(c, course, stopDrafts(c, course));
}

/** Due reviews, then the current stop from its saved step. After a long absence or in an extra ride, reviews only. */
export function firstSteps(c: RideContext): RideStep[] {
  const course = courseOf(c.pack);
  const away = reviewsOnly(c, course);
  let ids = dueItems(c.progress, c.at)
    .filter((id) => Object.hasOwn(c.pack.items, id) && course.askable(id))
    .slice(0, reviewCap(c.minutes) * (away ? 2 : 1));
  if (away && ids.length === 0) ids = weakest(c, course, RUSTY_COUNT);
  const stop = c.extra || (away && ids.length > 0) ? [] : stopDrafts(c, course);

  // The last review must not ask what the stop asks first.
  if (ids.length > 0 && ids.at(-1) === stop[0]?.step.item) {
    const clash = ids.pop()!;
    if (ids.length > 0) ids.splice(-1, 0, clash);
  }
  const drafts = [...reviewDrafts(c, course, ids, (id) => `review:${id}`), ...stop];
  return drafts.length > 0 ? complete(c, course, drafts) : practiceOrStop(c, course);
}

/** The stop that progress now points at, or practice when there is none, after a long absence or in an extra ride. */
export function moreSteps(c: RideContext, last?: string): RideStep[] {
  const course = courseOf(c.pack);
  const drafts = c.extra || reviewsOnly(c, course) ? [] : stopDrafts(c, course);
  return drafts.length > 0 ? complete(c, course, drafts) : practiceOrStop(c, course, last);
}
