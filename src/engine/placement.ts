// A short check for people who know some of a course already: two questions per stop, until one is missed.
import type { LineProgress, Pack, RideStep, Step } from '../shared/types.ts';
import { markKnown } from './reviews.ts';
import { courseOf, newProgress, optionsFor, shuffle } from './ride.ts';

/**
 * `asked` holds every question so far; unless `done`, the last one is waiting for its answer.
 * `missed` counts the wrong answers at the current stop.
 */
export interface PlacementState { stop: number; asked: RideStep[]; missed: number; done: boolean; knownStops: number }

const QUESTIONS_PER_STOP = 2;

/** Two characters of the stop, made up with other items when it has fewer. */
function questionItems(pack: Pack, stop: number): string[] {
  const { stops, askable } = courseOf(pack);
  const { id, items, steps } = stops[stop]!;
  // A stop whose own items are never asked about still has steps, on items from earlier.
  const own = items.filter(askable);
  const shuffled = shuffle(own.length > 0 ? own : [...new Set(steps.map((step) => step.item))], `placement:${id}`);
  const isCharacter = (item: string) => pack.items[item]!.kind === 'character';
  return [...shuffled.filter(isCharacter), ...shuffled.filter((item) => !isCharacter(item))].slice(0, QUESTIONS_PER_STOP);
}

/** May offer anything from the stop asked about and the stops before it. */
function question(pack: Pack, stop: number, id: string, number: number): RideStep {
  const course = courseOf(pack);
  const type = pack.items[id]!.kind === 'character' ? 'recognise' : 'meaning';
  const step: Step = { type, item: id };
  const key = `placement:${course.stops[stop]!.id}:${number}`;
  const known = new Set(course.stops.slice(0, stop + 1).flatMap((each) => each.items));
  const options = optionsFor(pack, course, step, stop, known, key);
  return { ...step, key, group: type === 'recognise' ? 'Recognise' : 'Meaning', review: false, introduce: [], options };
}

export function startPlacement(pack: Pack): PlacementState {
  return { stop: 0, asked: [question(pack, 0, questionItems(pack, 0)[0]!, 0)], missed: 0, done: false, knownStops: 0 };
}

export function answerPlacement(s: PlacementState, pack: Pack, correct: boolean): PlacementState {
  if (s.done) return s;
  const missed = s.missed + (correct ? 0 : 1);
  const items = questionItems(pack, s.stop);
  const { stops } = courseOf(pack);
  const answered = s.asked.filter((step) => step.key.startsWith(`placement:${stops[s.stop]!.id}:`)).length;
  if (answered < items.length) {
    return { ...s, missed, asked: [...s.asked, question(pack, s.stop, items[answered]!, answered)] };
  }
  if (missed > 0) return { ...s, missed, done: true };

  const stop = s.stop + 1;
  if (stop === stops.length) return { ...s, stop, knownStops: stop, done: true };
  return { stop, missed: 0, done: false, knownStops: stop, asked: [...s.asked, question(pack, stop, questionItems(pack, stop)[0]!, 0)] };
}

export function applyPlacement(s: PlacementState, pack: Pack, at: Date): LineProgress {
  const { stops, askable } = courseOf(pack);
  const known = stops.slice(0, s.knownStops).flatMap((stop) => stop.items).filter(askable);
  return { ...newProgress(), cards: Object.fromEntries(known.map((id) => [id, markKnown(at)])), stop: s.knownStops, placed: true };
}
