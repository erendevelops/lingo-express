// What the screens show of the week and of a line, worked out from the saved state.
import { comesBack, strength } from '../engine/reviews.ts';
import { dayKey, weekKey } from '../engine/schedule.ts';
import type { AppState, LineInfo, LineProgress, Pack, Snapshot, Stop } from '../shared/types.ts';

export function weekView(days: AppState['days'], now: Date): Snapshot['week'] {
  const today = dayKey(now);
  const [year, month, monday] = weekKey(now).split('-').map(Number) as [number, number, number];
  const firstUse = Object.keys(days).sort()[0];
  // Monday first.
  return Array.from({ length: 7 }, (_, index) => {
    const key = dayKey(new Date(year, month - 1, monday + index, 12));
    const status = days[key]?.status;
    if (status === 'done' || status === 'skipped') return { state: status };
    if (key === today && status !== 'left-early') return { state: 'today' as const };
    const unused = status === undefined && firstUse !== undefined && key > firstUse;
    const missed = key <= today && (status === 'partial' || status === 'left-early' || unused);
    return { state: missed ? ('missed' as const) : ('later' as const) };
  });
}

/** The place of today in the week, Monday first. */
export function weekday(now: Date): number {
  const [year, month, day] = dayKey(now).split('-').map(Number) as [number, number, number];
  return (new Date(year, month - 1, day).getDay() + 6) % 7;
}

/** The stop the train is at, and how many of its steps are done. Past the end there is none. */
function placeOf(stops: Stop[], progress: LineProgress): LineInfo['place'] {
  const stop = stops[progress.stop];
  if (!stop) return { stop: '', done: 0, of: 0 };
  return { stop: stop.id, done: Math.min(progress.step, stop.steps.length - 1), of: stop.steps.length };
}

export function lineView(pack: Pack, progress: LineProgress, now: Date): LineInfo {
  const state = (stop: number): 'did' | 'next' | 'later' => (stop < progress.stop ? 'did' : stop === progress.stop ? 'next' : 'later');
  const stops = pack.units.flatMap((unit) => unit.stops.map((stop) => ({ unit: unit.name, stop })));

  /** A stop named after a single sign is read as that sign is. */
  const readings = new Map(Object.values(pack.items).filter((item) => item.kind === 'character').map((item) => [item.text, item.reading]));
  const words = Object.values(pack.items).filter((item) => Object.hasOwn(progress.cards, item.id)).map((item) => {
    const card = progress.cards[item.id]!;
    const { id, text, reading, meaning, kind, reviewed } = item;
    return { id, text, reading, meaning, kind, strength: strength(card, now), comesBack: comesBack(card, now), reviewed };
  });

  return {
    manifest: pack.manifest,
    stops: stops.map(({ unit, stop: { id, name, title, summary, items } }, at) => {
      const reading = readings.get(name);
      const taught = items.map((item) => pack.items[item]!);
      const signs = taught.filter((item) => item.kind === 'character').map((item) => ({ text: item.text, reading: item.reading }));
      const row = signs.length > 1 && { signs };
      return { id, unit, name, title, summary, state: state(at), ...(reading !== undefined && { reading }), ...row, words: taught.length - signs.length };
    }),
    place: placeOf(stops.map(({ stop }) => stop), progress),
    words,
    rides: progress.rides,
    unreviewed: Object.values(pack.items).some((item) => !item.reviewed),
  };
}
