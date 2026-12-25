// Today: the window with one sign on it, which says what is next, and under it the line of stops.
import type { LineInfo, Snapshot } from '../../shared/types.ts';
import { app, plain } from '../bridge.ts';
import { announce, button, courseText, h } from '../dom.ts';
import { lineOfStops } from '../line.ts';
import { kick, set, spring } from '../motion.ts';
import type { Station } from '../scene.ts';
import type { Page, ShellContext } from '../shell.ts';
import { snd } from '../sound.ts';
import { t } from '../text/index.ts';

// What the window shows

/** The longest row of signs that the sign on the window has room for. */
const ROW_MOST = 5;

export const nextStop = (line: LineInfo) => line.stops.find((stop) => stop.state === 'next');

export function stationAt(line: LineInfo, at: number): Station {
  const { name, reading } = line.stops[at]!;
  return {
    text: name,
    reading,
    before: line.stops[at - 1]?.name,
    after: line.stops[at + 1]?.name,
  };
}

/** The station a ride ends at: the stop the train is at, or past the end the last one. */
export function arrivalStation(s: Snapshot): Station {
  const at = s.line.stops.findIndex((stop) => stop.state === 'next');
  return stationAt(s.line, at < 0 ? s.line.stops.length - 1 : at);
}

// The parts of the page

/** The number of the next ride. */
const rideNumber = (s: Snapshot) => s.lines.find((line) => line.id === s.line.manifest.id)!.rides + 1;

function headline(s: Snapshot): { title: (string | Node)[]; text: (string | Node)[] } {
  const { lang } = s.line.manifest;
  const named = (name: string) => courseText('span', name, lang);
  const words = t().today;
  const stop = nextStop(s.line);
  // A stop that teaches one row of signs is announced by the whole row.
  const next = stop?.signs && stop.signs.length <= ROW_MOST ? stop.signs.map(({ text }) => text).join(' ') : stop?.name;
  const title = next === undefined ? [words.endOfLine] : words.nextStop(named(next));
  const today = s.week[s.today]!.state;
  if (s.phase === 'due') return { title, text: [words.due(s.settings.minutes)] };
  if (today === 'skipped') return { title, text: [words.skipped] };
  if (today === 'done') return { title, text: [words.doneToday] };
  const last = s.line.stops.findLast((stop) => stop.state === 'did')?.name;
  return { title, text: last === undefined ? [words.rideAhead(rideNumber(s))] : words.rideAfter(rideNumber(s), named(last)) };
}

/** What stands on the window: one sign, and what can be done about it. */
function board(title: (string | Node)[], text: (string | Node)[], buttons: HTMLElement[]): HTMLElement[] {
  const sign = h('div', { class: 'notice' }, h('h1', { tabindex: -1 }, ...title), h('p', {}, ...text));
  return buttons.length ? [sign, h('div', { class: 'go' }, ...buttons)] : [sign];
}

function nextRide(s: Snapshot, context: ShellContext): HTMLElement {
  const { title, text } = headline(s);
  const again = s.phase === 'arrived' || s.week[s.today]!.state === 'done';
  const buttons = [button(t().today[again ? 'rideAgain' : 'depart'], { main: true, glyph: 'forward', onclick: () => context.depart() })];
  const on = h('div', { class: 'board' });
  if (s.phase === 'due' && s.skipsLeft > 0) {
    const skip = button(t().today.skipToday, { onclick: () => askSkip(context, on, skip, s.skipsLeft) });
    buttons.push(skip);
  }
  on.append(...board(title, text, buttons));
  return on;
}

export function holes(left: number): HTMLElement {
  const hole = (gone: boolean) => h('i', { class: gone ? 'gone' : undefined });
  return h('span', { class: 'holes', 'aria-hidden': true }, hole(left < 2), hole(left < 1));
}

/** The sign asks before a skip is used, and then shows it punched. */
function askSkip(context: ShellContext, on: HTMLElement, open: HTMLElement, left: number) {
  const before = [...on.children];
  const warning = t().today.skipWarning(left - 1);
  const turn = (...content: Element[]) => {
    on.replaceChildren(...content);
    content.forEach((each) => {
      set(each as HTMLElement, { y: 14, o: 0 });
      spring(each as HTMLElement, { y: 0, o: 1 }, 300, 24);
    });
  };
  const keep = () => {
    on.classList.remove('ask');
    on.onkeydown = null;
    turn(...before);
    open.focus({ preventScroll: true });
  };
  const take = async () => {
    for (const each of [yes, stay]) each.setAttribute('aria-disabled', 'true');
    let next: Snapshot;
    try {
      next = await app.skip();
    } catch (error) {
      on.querySelector('p')!.textContent = plain(error);
      announce(plain(error));
      stay.removeAttribute('aria-disabled');
      return stay.focus();
    }
    const [sign] = board([t().today.skipsLeft(next.skipsLeft)], [holes(next.skipsLeft)], []);
    on.classList.remove('ask');
    on.onkeydown = null;
    on.replaceChildren(sign!);
    // The buttons are gone, and focus must not go with them.
    sign!.querySelector('h1')!.focus({ preventScroll: true });
    snd.punch();
    kick(sign!, 's', -1.2, 500, 15);
    // Just after main has opened the PC, so that the punched hole stays in sight until then.
    setTimeout(() => void context.refresh(), 1000);
  };
  const stay = button(t().today.keepRide, { main: true, glyph: 'forward', onclick: keep });
  const yes = button(t().today.skipToday, { onclick: () => void take() });
  on.classList.add('ask');
  on.onkeydown = (event) => {
    if (event.key === 'Escape' && stay.getAttribute('aria-disabled') !== 'true') keep();
  };
  snd.tap();
  turn(...board([t().today.skipQuestion], [warning], [stay, yes]));
  stay.focus({ preventScroll: true });
  announce(`${t().today.skipQuestion} ${warning}`);
}

/** The week as a commuter pass, with the skips left. It stands on the Line Map. */
export function pass(s: Snapshot): HTMLElement {
  const days = s.week.map(({ state }, i) => {
    // Today stays marked until it is ridden or skipped.
    const now = state === 'today' && i === s.today;
    const kind = state === 'done' ? 'did' : now ? 'now' : state === 'today' || state === 'later' ? undefined : state;
    return h('span', { class: kind }, t().today.weekLabels[i]!, h('i'), h('span', { class: 'sr' }, t().today.dayStates[state]));
  });
  const top = h('small', {}, h('span', {}, t().today.pass(s.line.manifest.lineName)), h('span', {}, t().shell.ride(rideNumber(s))));
  const skips = h('div', { class: 'skips' }, h('span', {}, t().today.skipsLeft(s.skipsLeft)), holes(s.skipsLeft));
  return h('section', { class: 'tk pass', 'aria-label': t().today.thisWeek }, top, h('div', { class: 'week' }, ...days), skips);
}

export function todayPage(s: Snapshot, context: ShellContext): Page {
  const canvas = h('canvas', { role: 'img', 'aria-label': t().today.view(s.line.manifest.lineName) }) as HTMLCanvasElement;
  const result = s.phase === 'arrived' ? s.result : undefined;
  const line = lineOfStops(s, { ridden: result !== undefined, reached: result?.reached ?? [] });
  return {
    content: [h('div', { class: 'hero whole' }, canvas, nextRide(s, context)), line.el],
    mounted() {
      const { scene } = context;
      scene.show(canvas);
      scene.settle(result || s.week[s.today]!.state === 'done' ? 1 : 0.36, 150);
      line.mounted();
      announce([...document.querySelectorAll('.notice h1, .notice p')].map((each) => each.textContent).join(' '));
    },
  };
}
