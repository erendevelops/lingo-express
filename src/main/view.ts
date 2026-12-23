// What the screens show of the week and of a line, worked out from the saved state.
import { comesBack, strength } from '../engine/reviews.ts';
import { dayKey, weekKey } from '../engine/schedule.ts';
import type { AppState, LineInfo, LineProgress, Pack, Snapshot } from '../shared/types.ts';

const STRIP_LENGTH = 10;
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function weekView(days: AppState['days'], now: Date): Snapshot['week'] {
  const today = dayKey(now);
  const [year, month, monday] = weekKey(now).split('-').map(Number) as [number, number, number];
  const firstUse = Object.keys(days).sort()[0];
  return WEEK.map((label, index) => {
    const key = dayKey(new Date(year, month - 1, monday + index, 12));
    const status = days[key]?.status;
    if (status === 'done' || status === 'skipped') return { label, state: status };
    if (key === today && status !== 'left-early') return { label, state: 'today' as const };
    const unused = status === undefined && firstUse !== undefined && key > firstUse;
    const missed = key <= today && (status === 'partial' || status === 'left-early' || unused);
    return { label, state: missed ? ('missed' as const) : ('later' as const) };
  });
}

/** The place of today in the week, Monday first. */
export function weekday(now: Date): number {
  const [year, month, day] = dayKey(now).split('-').map(Number) as [number, number, number];
  return (new Date(year, month - 1, day).getDay() + 6) % 7;
}

export function lineView(pack: Pack, progress: LineProgress, now: Date): LineInfo {
  const state = (stop: number): 'did' | 'next' | 'later' => (stop < progress.stop ? 'did' : stop === progress.stop ? 'next' : 'later');
  const stops = pack.units.flatMap((unit) => unit.stops.map((stop) => ({ unit: unit.name, stop })));

  // A line that teaches single signs is pictured by them. On any other, items are too long for a strip,
  // and it shows the stops by name.
  const characters = stops.map(({ stop }) => stop.items.filter((id) => pack.items[id]!.kind === 'character'));
  const bySigns = characters.every((each) => each.length > 0);
  const strip = stops.flatMap(({ stop }, at) =>
    (bySigns ? characters[at]!.map((id) => pack.items[id]!.text) : [stop.name]).map((text) => ({ at, text, state: state(at) })));
  /** A stop named after a single sign is read as that sign is. */
  const readings = new Map(Object.values(pack.items).filter((item) => item.kind === 'character').map((item) => [item.text, item.reading]));
  // The current stop sits in the middle, with its neighbours either side.
  const current = Math.min(progress.stop, stops.length - 1);
  const first = strip.findIndex((each) => each.at === current);
  const size = strip.filter((each) => each.at === current).length;
  const from = Math.max(0, Math.min(first - Math.max(0, Math.floor((STRIP_LENGTH - size) / 2)), strip.length - STRIP_LENGTH));

  const words = Object.values(pack.items).filter((item) => Object.hasOwn(progress.cards, item.id)).map((item) => {
    const card = progress.cards[item.id]!;
    const { id, text, reading, meaning, kind, reviewed } = item;
    return { id, text, reading, meaning, kind, strength: strength(card, now), comesBack: comesBack(card, now), reviewed };
  });

  return {
    manifest: pack.manifest,
    stops: stops.map(({ unit, stop: { id, name, title, summary } }, at) => {
      const reading = readings.get(name);
      return { id, unit, name, title, summary, state: state(at), ...(reading !== undefined && { reading }) };
    }),
    strip: strip.slice(from, from + STRIP_LENGTH).map(({ text, state }) => ({ text, state })),
    words,
    rides: progress.rides,
    unreviewed: Object.values(pack.items).some((item) => !item.reviewed),
  };
}
