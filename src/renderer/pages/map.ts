// The Line Map: the whole course as one line that runs to and fro down the page, a unit at a time, and a
// sign that says what the picked stop teaches.
import type { LineInfo, Snapshot } from '../../shared/types.ts';
import { courseText, h } from '../dom.ts';
import { set, spring } from '../motion.ts';
import type { Page } from '../shell.ts';
import { snd } from '../sound.ts';

interface MapStop { name: string; title: string; summary: string; unit: string; state: 'did' | 'next' | 'later' | 'coming' }
interface MapUnit { name: string; stops: MapStop[] }

const PER_ROW = 8;
/** The room between two stops, beyond the widest name. */
const BETWEEN = 16;
/** From one row's track to the next, within a unit and where a unit's name has to fit between them. */
const ROW = 100;
const UNIT_ROW = 156;
/** The first row's track, with room above it for the unit's name. */
const TOP = 100;
/** How far above its track a unit is named. */
const NAMED = 100;
const SAID = { did: ', passed', next: ', you are here', later: '', coming: ', not built yet' };

/** The units in the order of the course: those that are built, then what is to come. */
function units(line: LineInfo): MapUnit[] {
  const all: MapUnit[] = [];
  const unit = (name: string) => {
    if (all.at(-1)?.name !== name) all.push({ name, stops: [] });
    return all.at(-1)!;
  };
  for (const stop of line.stops) unit(stop.unit).stops.push(stop);
  for (const later of line.manifest.comingLater) {
    for (const name of later.stops) unit(later.unit).stops.push({ name, title: 'Not built yet', summary: '', unit: later.unit, state: 'coming' });
  }
  return all;
}

/** A unit's stops in rows of much the same length, none longer than `most`. */
function inRows(count: number, most: number): number[] {
  const rows = Math.ceil(count / most);
  return Array.from({ length: rows }, (_, i) => Math.floor(count / rows) + (i < count % rows ? 1 : 0));
}

interface Row { y: number; backwards: boolean }
/** Where a stop is: its row, and its place across the map, from 0 to 1. */
interface Place { row: number; x: number }

/** The track through all the rows, joined at alternate ends by curves, as far as `x` of the row `last`. */
function track(rows: Row[], width: number, last: number, x: number): string {
  const inset = 0.115;
  let d = `M${0.03 * width} ${rows[0]!.y}`;
  for (let i = 0; i < last; i++) {
    const { y, backwards } = rows[i]!;
    const end = (backwards ? inset : 1 - inset) * width;
    const next = rows[i + 1]!.y;
    const bend = (next - y) / 2;
    d += `H${end}A${Math.min(bend, inset * width - 8)} ${bend} 0 0 ${backwards ? 0 : 1} ${end} ${next}`;
  }
  return `${d}H${x * width}`;
}

/** Text of the course inside a sentence of English is marked as such. */
function sentence(text: string, lang: string): (string | HTMLElement)[] {
  const course = /([^\u0000-\u024f\u2000-\u206f]+(?: +[^\u0000-\u024f\u2000-\u206f]+)*)/;
  return text.split(course).map((part, i) => (i % 2 ? courseText('span', part, lang) : part));
}

export function mapPage(s: Snapshot): Page {
  const { manifest, unreviewed } = s.line;
  const { lang, lineName, plannedRides } = manifest;
  const course = units(s.line);
  const stops = course.flatMap((unit) => unit.stops);
  // The stop the train is at, or the last one that is built.
  const next = stops.findIndex((stop) => stop.state === 'next');
  const here = next < 0 ? stops.findLastIndex((stop) => stop.state === 'did') : next;
  let picked = Math.max(0, here);

  const info = h('div', { class: 'info', role: 'status' });
  const buttons = stops.map((stop, i) => {
    const name = courseText('span', stop.name, lang, { class: 'label' });
    const props = { type: 'button', class: `mstop ${stop.state}`, 'data-stop': i, 'aria-pressed': false, tabindex: -1 };
    const button = h('button', props, name, h('span', { class: 'sr' }, SAID[stop.state]));
    button.onclick = () => {
      snd.tap();
      pick(i);
    };
    return button;
  });

  const describe = () => {
    const stop = stops[picked]!;
    const passed = stop.state === 'did' ? 'Passed. ' : stop.state === 'next' ? 'You are here. ' : '';
    const text = stop.state === 'coming' ? [`${stop.unit}. This stop comes in a later version.`] : [passed, ...sentence(stop.summary, lang)];
    const sign = courseText('span', stop.name, lang, { class: 'nm' });
    info.replaceChildren(sign, h('div', {}, h('strong', {}, stop.title), h('p', {}, ...text)));
    return sign;
  };

  const pick = (i: number) => {
    buttons[picked]!.setAttribute('aria-pressed', 'false');
    buttons[picked]!.tabIndex = -1;
    picked = i;
    const button = buttons[i]!;
    button.setAttribute('aria-pressed', 'true');
    button.tabIndex = 0;
    const sign = describe();
    set(sign, { r: -5, s: 0.92 });
    spring(sign, { r: 0, s: 1 }, 320, 13);
    // The sign stands over the foot of the page, so the stop has to clear it.
    button.style.scrollMarginBottom = `${info.offsetHeight + 8}px`;
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: 'nearest' });
  };

  const names = course.map((unit) => h('h2', {}, unit.name));
  const space = 'http://www.w3.org/2000/svg';
  const art = document.createElementNS(space, 'svg');
  art.setAttribute('aria-hidden', 'true');
  const [all, gone] = ['track', 'gone'].map((name) => {
    const path = document.createElementNS(space, 'path');
    path.setAttribute('class', name);
    art.append(path);
    return path;
  }) as [SVGPathElement, SVGPathElement];
  // Each unit's name stands before its stops, as the line is read.
  let at = 0;
  const parts = course.flatMap((unit, i) => [names[i]!, ...buttons.slice(at, (at += unit.stops.length))]);
  const map = h('div', { class: 'map', role: 'group', 'aria-label': 'Stops on the line' }, art as unknown as HTMLElement, ...parts);
  map.onkeydown = (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const to = step ? picked + step : event.key === 'Home' ? 0 : event.key === 'End' ? stops.length - 1 : undefined;
    if (to === undefined) return;
    event.preventDefault();
    if (to >= 0 && to < stops.length && to !== picked) pick(to);
  };

  /** Places everything for the width there is. Fewer stops share a row when their names need more room. */
  let width = 0;
  const layout = () => {
    width = map.clientWidth;
    const widest = Math.max(24, ...buttons.map((button) => button.querySelector<HTMLElement>('.label')!.offsetWidth));
    const most = Math.max(2, Math.min(PER_ROW, Math.floor((0.72 * width) / (widest + BETWEEN)) + 1));
    const rows: Row[] = [];
    const places: Place[] = [];
    course.forEach((unit, u) => {
      inRows(unit.stops.length, most).forEach((count, r) => {
        const row = { y: rows.length ? rows.at(-1)!.y + (r ? ROW : UNIT_ROW) : TOP, backwards: rows.length % 2 === 1 };
        if (r === 0) {
          // Beside a curve on the left, a name starts further in.
          names[u]!.style.left = `${rows.length && !row.backwards ? 13 : 3}%`;
          names[u]!.style.top = `${row.y - NAMED}px`;
        }
        rows.push(row);
        for (let i = 0; i < count; i++) {
          const across = count === 1 ? 0.5 : 0.14 + (i * 0.72) / (count - 1);
          places.push({ row: rows.length - 1, x: row.backwards ? 1 - across : across });
        }
      });
    });
    places.forEach(({ row, x }, i) => Object.assign(buttons[i]!.style, { left: `${x * 100}%`, top: `${rows[row]!.y}px` }));
    map.style.height = `${rows.at(-1)!.y + 30}px`;
    const end = rows.length - 1;
    all.setAttribute('d', track(rows, width, end, rows[end]!.backwards ? 0.03 : 0.97));
    const train = places[here];
    gone.setAttribute('d', train ? track(rows, width, train.row, train.x) : '');
  };

  const note = unreviewed ? h('p', { class: 'note' }, 'This course hasn’t been checked by a fluent speaker yet.') : null;
  const words = h('div', {}, h('h1', { tabindex: -1 }, lineName), h('p', {}, `About ${plannedRides} rides, end to end. Pick a stop to see what it teaches.`), note);
  return {
    content: [h('div', { class: 'head' }, words), map, info],
    mounted() {
      layout();
      buttons[picked]!.setAttribute('aria-pressed', 'true');
      buttons[picked]!.tabIndex = 0;
      describe();
      // A page that grows a scrollbar, or a window that changes size, is placed again.
      const watch = new ResizeObserver(() => {
        if (!map.isConnected) return watch.disconnect();
        if (map.clientWidth === width) return;
        layout();
      });
      watch.observe(map);
    },
  };
}
