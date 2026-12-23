// The line of stops, on Today and after a ride: every stop of the current unit, the finished ones ticked
// and the current one's ring filled by its share of steps done.
import type { Snapshot } from '../shared/types.ts';
import { courseText, h, svg } from './dom.ts';
import { calm, set, spring } from './motion.ts';
import { t } from './text/index.ts';

/** The least room for a stop: with a name of a few signs, and with a longer one, which may break. */
const CELL = 58;
const WIDE_CELL = 104;
/** When the line starts to run after a ride, and when the first tick lands. */
const RUN_MS = 500;
const LAND_MS = 950;

const TICK = 'M5 12.5l4.5 4.5L19 7.5';

/** `reached` are the stops finished in the ride just ridden, and `ridden` says that there was one. */
export function lineOfStops(s: Snapshot, o: { ridden: boolean; reached: string[] }): { el: HTMLElement; mounted(): void } {
  const { stops, place, manifest } = s.line;
  const words = t().line;
  // Past the end, the last unit.
  const unit = (stops.find((stop) => stop.id === place.stop) ?? stops.at(-1)!).unit;
  const own = stops.filter((stop) => stop.unit === unit);
  const current = own.findIndex((stop) => stop.id === place.stop);
  const percent = Math.round((100 * place.done) / (place.of || 1));
  const long = own.some((stop) => [...stop.name].length > 3);

  const items = own.map((stop, i) => {
    const here = i === current;
    const did = stop.state === 'did';
    const today = did && o.reached.includes(stop.id);
    const ring = h('i', { 'aria-hidden': true }, did ? (svg([TICK], { width: 4 }) as unknown as HTMLElement) : null);
    // Where the note says as much, it is what is read.
    const said = today ? words.doneToday : did ? words.done : here ? words.hereState(percent) : words.toCome;
    const note = today ? words.doneToday : here ? words.here : null;
    const item = h('li', { class: did ? 'did' : here ? 'here' : 'later' },
      courseText('b', stop.name, manifest.lang), ring, h('span', { class: 'sr' }, `, ${said}`), note && h('em', { 'aria-hidden': true }, note));
    if (here) item.style.setProperty('--part', String(percent));
    return { item, ring, today, here };
  });

  const fill = h('i');
  const run = h('span', { class: 'run', 'aria-hidden': true }, fill);
  const list = h('ul', { class: long ? 'line long' : 'line', 'aria-label': words.stops }, ...items.map((each) => each.item));
  const rail = h('div', { class: 'stoprail' }, run, list);
  const count = words.count(own.filter((stop) => stop.state === 'did').length, own.length);
  const head = h('div', { class: 'sect' }, h('h2', {}, unit), h('span', {}, count));
  const el = h('section', { class: 'stopline' }, head, rail);

  /** Shows as many whole stops as there is room for, the current one in sight. */
  let width = 0;
  const layout = () => {
    width = list.clientWidth;
    const n = own.length;
    const fits = Math.max(1, Math.min(n, Math.floor(width / (long ? WIDE_CELL : CELL))));
    const at = current < 0 ? n - 1 : current;
    const from = Math.max(0, Math.min(n - fits, at - Math.floor((fits - 1) / 2)));
    items.forEach(({ item }, i) => item.classList.toggle('sr', i < from || i >= from + fits));
    // Where stops are out of sight, the track runs off that side.
    const half = 50 / fits;
    const left = from > 0 ? 0 : half;
    rail.style.setProperty('--left', `${left}%`);
    rail.style.setProperty('--right', `${from + fits < n ? 0 : half}%`);
    rail.style.setProperty('--run', `${((at - from + 0.5) * 100) / fits - left}%`);
    // The names share one height, so that the track runs through all the rings.
    rail.style.removeProperty('--head');
    const tallest = Math.max(...items.slice(from, from + fits).map(({ item }) => item.querySelector('b')!.offsetHeight));
    rail.style.setProperty('--head', `${tallest}px`);
  };

  return {
    el,
    mounted() {
      layout();
      // Placing changes the size of what is watched, so it waits for the next frame.
      let frame = 0;
      const watch = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        if (!list.isConnected) return watch.disconnect();
        frame = requestAnimationFrame(() => {
          if (list.isConnected && list.clientWidth !== width) layout();
        });
      });
      watch.observe(list);
      if (!o.ridden || calm.matches) return;
      // The line runs on to the new stop, and the ticks and the ring land after it.
      const fresh = items.filter((each) => each.today);
      const cell = items[current < 0 ? own.length - 1 : current]!.item.offsetWidth;
      set(fill, { x: -cell * fresh.length });
      setTimeout(() => spring(fill, { x: 0 }, 60, 15), RUN_MS);
      const landing = [...fresh, ...items.filter((each) => each.here)];
      for (const { ring } of landing) set(ring, { s: 0.2, o: 0 });
      landing.forEach(({ ring }, i) => setTimeout(() => spring(ring, { s: 1, o: 1 }, 420, 17), LAND_MS + i * 160));
    },
  };
}
