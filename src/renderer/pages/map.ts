// The Line Map: the whole course as one line, read as a page is: each row from left to right, a unit at a
// time. A sign at the foot says what the picked stop teaches.
import type { LineInfo, Snapshot } from '../../shared/types.ts';
import { courseText, h } from '../dom.ts';
import { set, spring } from '../motion.ts';
import type { Page } from '../shell.ts';
import { pass } from './today.ts';
import { snd } from '../sound.ts';
import { t } from '../text/index.ts';

interface Sign { text: string; reading: string }
interface MapStop { name: string; signs?: Sign[]; words?: number; title: string; summary: string; unit: string; state: 'did' | 'next' | 'later' | 'coming' }
interface MapUnit { name: string; stops: MapStop[] }

const PER_ROW = 8;
/** The room between two names. */
const BETWEEN = 26;
/** From a row's track up to its names, and down to whatever comes next. */
const ABOVE = 58;
const BELOW = 46;
/** What a unit's name keeps between itself and the unit before, and the names under it. */
const UNIT_GAP = 26;
const NAME_GAP = 14;
/** What is read after a stop's name. */
const said = (state: MapStop['state']) => (state === 'later' ? '' : t().map[({ did: 'passed', next: 'here', coming: 'coming' } as const)[state]]);

/** The units in the order of the course: those that are built, then what is to come. */
function units(line: LineInfo): MapUnit[] {
  const all: MapUnit[] = [];
  const unit = (name: string) => {
    if (all.at(-1)?.name !== name) all.push({ name, stops: [] });
    return all.at(-1)!;
  };
  for (const stop of line.stops) unit(stop.unit).stops.push(stop);
  for (const later of line.manifest.comingLater) {
    for (const name of later.stops) unit(later.unit).stops.push({ name, title: t().map.notBuilt, summary: '', unit: later.unit, state: 'coming' });
  }
  return all;
}

/** Signs stand in fives, as their table does, and pairs of signs in threes. */
const across = (signs: Sign[]) => (signs.some(({ text }) => [...text].length > 1) ? 3 : 5);

/** What a stop is called on the map: its name, or the whole row of signs that it teaches. */
function nameOf(stop: MapStop, lang: string): HTMLElement {
  if (!stop.signs) return courseText('span', stop.name, lang, { class: 'label' });
  const label = h('span', { class: 'label row' }, ...stop.signs.map(({ text }) => courseText('span', text, lang)));
  label.style.setProperty('--across', String(across(stop.signs)));
  return label;
}

/** The sign of the picked stop. A row of signs has under each how it sounds. */
function signOf(stop: MapStop, lang: string): HTMLElement {
  if (!stop.signs) return courseText('span', stop.name, lang, { class: 'nm' });
  const each = stop.signs.map(({ text, reading }) => h('span', {}, courseText('b', text, lang), h('small', {}, reading)));
  const sign = h('span', { class: 'nm row' }, ...each);
  sign.style.setProperty('--across', String(across(stop.signs) * (across(stop.signs) === 3 ? 2 : 1)));
  return sign;
}

/** Text of the course inside a sentence of the interface is marked as such. */
function sentence(text: string, lang: string): (string | HTMLElement)[] {
  const course = /([^\u0000-\u024f\u2000-\u206f]+(?: +[^\u0000-\u024f\u2000-\u206f]+)*)/;
  return text.split(course).map((part, i) => (i % 2 ? courseText('span', part, lang) : part));
}

export function mapPage(s: Snapshot): Page {
  const { manifest, unreviewed } = s.line;
  const { lang, lineName, comingLater } = manifest;
  const course = units(s.line);
  const stops = course.flatMap((unit) => unit.stops);
  // The stop the train is at, or the last one that is built.
  const next = stops.findIndex((stop) => stop.state === 'next');
  const here = next < 0 ? stops.findLastIndex((stop) => stop.state === 'did') : next;
  let picked = Math.max(0, here);

  const info = h('div', { class: 'info', role: 'status' });
  const buttons = stops.map((stop, i) => {
    const name = nameOf(stop, lang);
    const props = { type: 'button', class: `mstop ${stop.state}`, 'data-stop': i, 'aria-pressed': false, tabindex: -1 };
    const button = h('button', props, name, h('span', { class: 'sr' }, said(stop.state)));
    button.onclick = () => {
      snd.tap();
      pick(i);
    };
    // Reached by key, it may be behind the sign. A click must not move what is being clicked.
    button.onfocus = () => {
      if (button.matches(':focus-visible')) reveal(button);
    };
    return button;
  });

  const describe = () => {
    const stop = stops[picked]!;
    const about = () => (stop.signs ? [t().map.holds(stop.signs.length, stop.words ?? 0)] : sentence(stop.summary, lang));
    const text = stop.state === 'coming' ? [t().map.comingLater(stop.unit)]
      : stop.state === 'did' ? t().map.didAbout(about())
        : stop.state === 'next' ? t().map.nextAbout(about()) : about();
    const sign = signOf(stop, lang);
    info.replaceChildren(sign, h('div', {}, h('strong', {}, stop.title), h('p', {}, ...text)));
    return sign;
  };

  /** The sign stands over the foot of the page, so a stop has to clear it. */
  const reveal = (button: HTMLElement) => {
    button.style.scrollMarginBottom = `${info.offsetHeight + 8}px`;
    button.scrollIntoView({ block: 'nearest' });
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
    button.focus({ preventScroll: true });
    reveal(button);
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
  const map = h('div', { class: 'map', role: 'group', 'aria-label': t().map.stopsOnLine }, art as unknown as HTMLElement, ...parts);
  map.onkeydown = (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const to = step ? picked + step : event.key === 'Home' ? 0 : event.key === 'End' ? stops.length - 1 : undefined;
    if (to === undefined) return;
    event.preventDefault();
    if (to >= 0 && to < stops.length && to !== picked) pick(to);
  };

  /** Places everything for the width there is: every row has the same places, so that stops stand in columns. */
  let width = 0;
  const layout = () => {
    width = map.clientWidth;
    const labels = buttons.map((button) => button.querySelector<HTMLElement>('.label')!);
    for (const label of labels) label.style.maxWidth = '';
    // Names longer than this are broken into lines.
    const widest = Math.min(width / 3, Math.max(24, ...labels.map((label) => label.offsetWidth))) + BETWEEN;
    const most = Math.min(PER_ROW, Math.max(...course.map((unit) => unit.stops.length)));
    const columns = Math.max(2, Math.min(most, Math.floor(width / widest)));
    const cell = width / columns;
    for (const label of labels) label.style.maxWidth = `${Math.floor(cell - BETWEEN / 2)}px`;

    /** The tracks of the rows, and where the last of them ends. */
    const rows: number[] = [];
    const places: { row: number; x: number }[] = [];
    let y = 0;
    let first = 0;
    course.forEach((unit, u) => {
      const name = names[u]!;
      if (u) y += UNIT_GAP;
      name.style.top = `${y}px`;
      y += name.offsetHeight + NAME_GAP;
      for (let from = 0; from < unit.stops.length; from += columns) {
        const count = Math.min(columns, unit.stops.length - from);
        y += Math.max(...labels.slice(first + from, first + from + count).map((label) => label.offsetHeight)) + ABOVE;
        for (let i = 0; i < count; i++) places.push({ row: rows.length, x: (i + 0.5) * cell });
        rows.push(y);
        y += BELOW;
      }
      first += unit.stops.length;
    });
    places.forEach(({ row, x }, i) => Object.assign(buttons[i]!.style, { left: `${x}px`, top: `${rows[row]!}px` }));
    map.style.height = `${rows.at(-1)! + 30}px`;
    /** From the first stop to this one. A row runs off the right, and the next comes in from the left. */
    const to = (place: { row: number; x: number }) =>
      rows.slice(0, place.row + 1).map((at, i) => `M${i ? 0 : cell / 2} ${at}H${i === place.row ? place.x : width}`).join('');
    all.setAttribute('d', to(places.at(-1)!));
    gone.setAttribute('d', places[here] ? to(places[here]) : '');
  };

  // Only what is built is promised.
  const built = s.line.stops.length;
  const ready = t().map.ready(built, comingLater.length > 0);
  const note = unreviewed ? h('p', { class: 'note' }, t().map.unchecked) : null;
  const words = h('div', {}, h('h1', { tabindex: -1 }, lineName), h('p', {}, ready), note);
  return {
    content: [h('div', { class: 'head' }, words, pass(s)), map, info],
    mounted() {
      layout();
      buttons[picked]!.setAttribute('aria-pressed', 'true');
      buttons[picked]!.tabIndex = 0;
      describe();
      reveal(buttons[picked]!);
      // A page that grows a scrollbar, or a window that changes size, is placed again.
      // Placing changes the size of what is watched, so it waits for the next frame.
      let frame = 0;
      const watch = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        if (!map.isConnected) return watch.disconnect();
        frame = requestAnimationFrame(() => {
          if (!map.isConnected || map.clientWidth === width) return;
          layout();
          reveal(buttons[picked]!);
        });
      });
      watch.observe(map);
    },
  };
}
