// The dashboard: a sidebar that is a stretch of line, with a small train at the chosen stop, and the page
// beside it. In a ride the same line carries the ride's steps.
import type { Snapshot } from '../shared/types.ts';
import { app } from './bridge.ts';
import { courseText, h, svg } from './dom.ts';
import { calm, kick, set, spring } from './motion.ts';
import { mapPage } from './pages/map.ts';
import { settingsPage } from './pages/settings.ts';
import { todayPage } from './pages/today.ts';
import { wordsPage } from './pages/words.ts';
import type { Scene } from './scene.ts';
import { isMuted, setMuted, snd } from './sound.ts';
import { clockLocale, t } from './text/index.ts';

export type PageId = 'today' | 'map' | 'words' | 'settings';
export interface RideSidebar { at(groups: string[], place: number): void; time(secondsLeft: number, held: boolean): void; arriving(station: string): void }
/** What the pages can ask of the app. */
export interface ShellContext {
  scene: Scene;
  refresh(next?: Snapshot): Promise<void>;
  /** Takes in a snapshot that the page on screen already shows, so that it is not drawn again. */
  keep(next: Snapshot): void;
  depart(): void;
  endRide(): void;
  /** Goes to another page of the dashboard. */
  go(page: PageId): void;
  /** Draws the page on screen again, if what it shows may have changed. */
  redraw(): void;
}
/** A page's content, and what it has to do once that is on screen. */
export interface Page { content: HTMLElement[]; mounted?(): void }

/** The distance between two stops of the sidebar. */
const STOP_HEIGHT = 62;
const PAGES: [PageId, (s: Snapshot, context: ShellContext) => Page][] = [
  ['today', todayPage],
  ['map', mapPage],
  ['words', wordsPage],
  ['settings', settingsPage],
];

let context: ShellContext;
let current: PageId = 'today';
/** The last snapshot taken in, which a page is drawn from. */
let latest: Snapshot;
let markY = 0;

export function keepSnapshot(s: Snapshot): void {
  latest = s;
}

export function initShell(c: ShellContext): void {
  context = c;
  addEventListener('pointerdown', (event) => {
    if (!(event.target as Element).closest?.('.linepick')) shutMenu();
  });
  addEventListener('resize', fitRide);
}

const part = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const EXIT = () => svg(['M4 26V4h13v22zM21 10l5 5-5 5M12 15h13'], { box: '0 0 30 30' });

/** Switches between the dashboard's pages and the window of a ride. */
function riding(on: boolean) {
  part('#dash').classList.toggle('ride', on);
  part('#ui').hidden = part('#scene').hidden = !on;
  part('.page').inert = on;
  // A ride's words and window do not stay behind, unseen, once it is over.
  if (!on) for (const each of ['#win', '#msg', '#sill']) part(each).replaceChildren();
}

function sidebar(label: string, pick: HTMLElement, stops: HTMLElement[], foot: (HTMLElement | null)[]) {
  const side = part('.side');
  const mark = h('span', { id: 'mark', 'aria-hidden': true });
  side.setAttribute('aria-label', label);
  side.replaceChildren(pick, h('div', { class: 'stops' }, ...stops, mark), ...foot.filter((each) => each !== null));
  set(mark, { y: markY });
}

/** Sends the train to the stop at this place. */
function drive(place: number, k = 150, c = 18) {
  markY = place * STOP_HEIGHT;
  const mark = document.getElementById('mark');
  if (mark) spring(mark, { y: markY }, k, c);
}

// The line menu

export function shutMenu(): void {
  document.querySelector('.menu')?.remove();
  document.querySelector('.linebtn[aria-expanded]')?.setAttribute('aria-expanded', 'false');
}

/** The line's roundel and name. Without `open`, it only says which line this is. */
function linePick(s: Snapshot, open: boolean): HTMLElement {
  const { glyph, lang, lineName } = s.line.manifest;
  const roundel = courseText('span', glyph, lang, { class: 'rd' });
  if (!open) {
    const shut = h('button', { type: 'button', class: 'linebtn', 'aria-disabled': true }, roundel, lineName);
    return h('div', { class: 'linepick' }, shut);
  }
  const chevron = svg(['M2 5l6 6 6-6'], { box: '0 0 16 16' });
  const button = h('button', { type: 'button', class: 'linebtn', 'aria-haspopup': 'menu', 'aria-expanded': false }, roundel, lineName, chevron);
  const box = h('div', { class: 'linepick' }, button);
  button.onclick = () => (box.querySelector('.menu') ? shutMenu() : openMenu(s, box, button));
  return box;
}

function openMenu(s: Snapshot, box: HTMLElement, button: HTMLElement) {
  const items = s.lines.map((line) => {
    const chosen = line.id === s.line.manifest.id;
    const swatch = h('i');
    swatch.style.background = line.colour;
    const name = h('span', {}, line.name, h('small', {}, t().shell.ride(line.rides + 1)));
    const tick = chosen ? svg(['M4 12.5l5 5L20 7'], { name: 'tick', width: 3.4 }) : null;
    const item = h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': chosen }, swatch, name, tick);
    item.onclick = () => void chooseLine(line.id);
    return item;
  });
  const menu = h('div', { class: 'menu', role: 'menu' }, ...items);
  menu.onkeydown = (event) => {
    if (event.key === 'Tab') return shutMenu();
    if (event.key === 'Escape') {
      shutMenu();
      return button.focus();
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    items[(items.indexOf(document.activeElement as HTMLElement) + step + items.length) % items.length]!.focus();
  };
  box.append(menu);
  button.setAttribute('aria-expanded', 'true');
  set(menu, { s: 0.7, o: 0, y: -10 });
  spring(menu, { s: 1, o: 1, y: 0 }, 480, 26);
  (items.find((item) => item.getAttribute('aria-checked') === 'true') ?? items[0]!).focus();
}

/** Main refuses these once a lock has come on, and then the screen is only out of date. */
async function chooseLine(id: string) {
  shutMenu();
  let next: Snapshot | undefined;
  try {
    next = await app.setLine(id);
  } catch (error) {
    console.warn(error);
  }
  await context.refresh(next);
  if (!next) return;
  context.scene.jolt(0.5);
  part('.linebtn').focus();
}

// The pages

/** Puts a page beside the sidebar, its parts arriving one after another. `from` is the page left. */
function turn(s: Snapshot, page: PageId, from?: PageId, still = false) {
  const order = PAGES.map(([id]) => id);
  const at = order.indexOf(page);
  current = page;
  for (const button of document.querySelectorAll<HTMLElement>('.stops button')) {
    if (button.dataset.page === page) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  drive(at);
  const main = part('.page');
  main.classList.remove('welcome');
  const { content, mounted } = PAGES[at]![1](s, context);
  main.replaceChildren(...content);
  main.scrollTop = 0;
  mounted?.();
  if (still) return;
  const start = from === undefined ? 14 : at > order.indexOf(from) ? 46 : -46;
  content.forEach((el, i) => {
    set(el, { y: start, o: 0 });
    setTimeout(() => spring(el, { y: 0, o: 1 }, 260, 25), calm.matches ? 0 : i * 38);
  });
}

export function openPage(page: PageId): void {
  snd.clack(0.9);
  turn(latest, page, current);
  focusPage();
}

/** Today and Settings show the settings. Either is drawn again in place, the focus and scroll kept. */
export function redrawPage(): void {
  if (part('#dash').classList.contains('ride') || (current !== 'today' && current !== 'settings')) return;
  inPlace(part('.page'), () => turn(latest, current, undefined, true));
}

/** Draws the sidebar and the page again in the language now chosen, the focus and scroll kept. */
export function relabel(): void {
  if (part('#dash').classList.contains('ride')) return;
  inPlace(part('#dash'), () => showPages(latest, undefined, true));
}

/** Draws again, with the focus on the same control within `scope` and the page where it was scrolled to. */
function inPlace(scope: HTMLElement, draw: () => void) {
  const main = part('.page');
  const focusable = () => [...scope.querySelectorAll<HTMLElement>('h1, button, [tabindex]')];
  const at = focusable().indexOf(document.activeElement as HTMLElement);
  const top = main.scrollTop;
  draw();
  main.scrollTop = top;
  if (at >= 0) focusable()[at]?.focus({ preventScroll: true });
}

/** Moves focus to what the page is for. */
function focusPage() {
  const main = part('.page');
  (main.querySelector<HTMLElement>('.go button') ?? main.querySelector<HTMLElement>('h1'))?.focus({ preventScroll: true });
}

function stopButton(s: Snapshot, id: PageId): HTMLElement {
  const shut = id === 'settings' && s.locked;
  const note = shut ? h('span', { class: 'sr' }, t().shell.openAfterRide) : null;
  const button = h('button', { type: 'button', 'data-page': id, 'aria-disabled': shut ? true : undefined }, t().shell.pages[id], note);
  button.onclick = () => {
    if (shut) {
      kick(button, 'x', 260, 700, 16);
      return snd.tap();
    }
    if (current === id) return;
    snd.clack(0.9);
    turn(latest, id, current);
  };
  button.onkeydown = (event) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    const next = step && (step > 0 ? button.nextElementSibling : button.previousElementSibling);
    if (!(next instanceof HTMLButtonElement)) return;
    event.preventDefault();
    next.focus();
  };
  return button;
}

/** Out of the way: main minimises the app, and opens the PC first if a ride has just earned that. */
async function close() {
  try {
    await app.close();
  } catch (error) {
    console.warn(error);
  }
  await context.refresh();
}

/** With `still`, the page is put there without arriving, and nothing takes the focus. */
export function showPages(s: Snapshot, page?: PageId, still = false): void {
  riding(false);
  let wanted = page ?? current;
  if (s.locked && wanted === 'settings') wanted = 'today';
  // Until the ride just ridden has opened the PC, its line stays.
  const opening = s.phase === 'arrived' && s.result!.opensPc;
  const leave = s.locked ? null : h('button', { type: 'button', class: 'leave', onclick: () => void close() }, EXIT(), t().shell.close);
  sidebar(t().shell.main, linePick(s, !s.locked && !opening), PAGES.map(([id]) => stopButton(s, id)), [leave]);
  turn(s, wanted, undefined, still);
  if (!still) focusPage();
}

// Steps: a ride's, and the welcome's

/** The line of steps, the train at the one being done. */
function steps(labels: (string | HTMLElement)[]) {
  const stops = labels.map((label) => h('div', { class: 'step' }, label));
  const at = (place: number) => {
    drive(place, 60, 13);
    stops.forEach((stop, i) => {
      stop.classList.toggle('past', i < place);
      if (i === place) stop.setAttribute('aria-current', 'step');
      else stop.removeAttribute('aria-current');
    });
  };
  return { stops, at };
}

/** The sidebar of the welcome. */
export function showSteps(s: Snapshot, labels: string[], place: number): void {
  riding(false);
  const line = steps(labels);
  sidebar(t().shell.settingUp, linePick(s, false), line.stops, []);
  part('.stops').style.setProperty('--n', String(labels.length));
  line.at(place);
}

/** Narrow windows have the sidebar above the ride's window. */
function fitRide() {
  if (part('#dash').classList.contains('ride')) part('#ui').style.setProperty('--top', `${part('.side').offsetHeight + 14}px`);
}

const SPEAKER = 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z';

function muteButton(): HTMLElement {
  const button = h('button', { type: 'button', class: 'icon', 'data-press': true, 'aria-label': t().shell.muteSounds });
  const paint = () => {
    const waves = isMuted() ? 'M16 9.5l5 5M21 9.5l-5 5' : 'M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11';
    button.replaceChildren(svg([SPEAKER, waves], { width: 2.4 }));
    button.setAttribute('aria-pressed', String(isMuted()));
  };
  button.onclick = () => {
    setMuted(!isMuted());
    paint();
  };
  paint();
  return button;
}

const clockTime = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** No more groups of a ride than this are on the line at once. */
const GROUPS_SHOWN = 6;

export function showRide(destination: string, locked: boolean): RideSidebar {
  riding(true);
  shutMenu();
  // The page that was left goes once it has faded out.
  setTimeout(() => {
    if (part('#dash').classList.contains('ride')) part('.page').replaceChildren();
  }, 600);
  const destinationStop = courseText('span', destination, latest.line.manifest.lang);
  let line = steps([destinationStop]);
  let shown = '';
  const time = h('b');
  const eta = h('span');
  const timer = h('div', { role: 'timer', 'aria-label': t().shell.timeLeft }, time, eta);
  const end = locked ? null : h('button', { type: 'button', class: 'leave', onclick: () => context.endRide() }, EXIT(), t().shell.endRide);
  markY = 0;
  sidebar(t().shell.todaysRide, linePick(latest, false), line.stops, [h('div', { class: 'clock' }, timer, muteButton()), end]);
  part('.stops').style.setProperty('--n', '1');
  return {
    at(groups, place) {
      // One group stays behind the train, and the destination is always at the end.
      const from = Math.max(0, Math.min(place - 1, groups.length - GROUPS_SHOWN));
      const labels = groups.slice(from, from + GROUPS_SHOWN);
      if (JSON.stringify(labels) !== shown) {
        shown = JSON.stringify(labels);
        line = steps([...labels, destinationStop]);
        const stops = part('.stops');
        for (const stop of stops.querySelectorAll('.step')) stop.remove();
        stops.prepend(...line.stops);
        stops.style.setProperty('--n', String(line.stops.length));
        fitRide();
      }
      // The destination follows the last group, however many are out of sight.
      line.at(place >= groups.length ? labels.length : place - from);
    },
    time(secondsLeft, held) {
      const seconds = Math.max(0, Math.ceil(secondsLeft));
      time.textContent = clockTime(seconds);
      const arrival = new Date(Date.now() + seconds * 1000).toLocaleTimeString(clockLocale(), { hour: 'numeric', minute: '2-digit' });
      eta.textContent = held ? t().shell.waiting : t().shell[locked ? 'pcOpens' : 'arrives'](arrival);
    },
    // The ride may have gone on past the stop it set out for.
    arriving(station) {
      eta.textContent = t().shell.arriving;
      destinationStop.textContent = station;
    },
  };
}
