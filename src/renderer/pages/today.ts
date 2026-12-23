// Today: the next stop, the window, the strip of stops, the commuter pass and what comes back. After a
// ride it shows where the train got to and what was earned.
import type { LineInfo, RideResult, Snapshot } from '../../shared/types.ts';
import { app, plain } from '../bridge.ts';
import { announce, button, courseText, h } from '../dom.ts';
import { calm, kick, set, spring } from '../motion.ts';
import type { Station } from '../scene.ts';
import type { Page, ShellContext } from '../shell.ts';
import { snd } from '../sound.ts';

const NUMBERS: Record<number, string> = { 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten' };
const DAY_WORDS = { done: 'ridden', skipped: 'skipped', missed: 'missed', today: 'today', later: 'to come' };
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const COUNTDOWN_SECONDS = 12;
const NOT_OPENED = 'Your PC didn’t open from here. It opens by itself in a few seconds. If it doesn’t, press Ctrl+Alt+Del.';

// The countdown to the PC opening, which outlasts the page it is shown on.

let countdown: { left: number; timer: ReturnType<typeof setInterval> | undefined; message?: string } | undefined;

function paintCountdown() {
  const label = document.getElementById('auto');
  if (!label || !countdown) return;
  label.textContent = countdown.message ?? (countdown.timer ? `or it opens in ${countdown.left}` : '');
}

async function openNow(context: ShellContext) {
  if (countdown) {
    clearInterval(countdown.timer);
    countdown.timer = undefined;
  }
  paintCountdown();
  snd.open();
  try {
    await app.openPc();
  } catch (error) {
    console.warn(error);
    if (countdown) countdown.message = NOT_OPENED;
    announce(NOT_OPENED);
    return paintCountdown();
  }
  await context.refresh();
}

/** Starts once for each arrival. */
export function startCountdown(context: ShellContext): void {
  if (countdown) return paintCountdown();
  countdown = { left: COUNTDOWN_SECONDS, timer: undefined };
  countdown.timer = setInterval(() => {
    countdown!.left--;
    if (countdown!.left <= 0) void openNow(context);
    else paintCountdown();
  }, 1000);
  paintCountdown();
}

export function stopCountdown(): void {
  clearInterval(countdown?.timer);
  countdown = undefined;
}

// What the window shows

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

/** The station a ride ends at: the last stop it reached, or else the last one there is behind the train. */
export function arrivalStation(s: Snapshot): Station {
  const { stops } = s.line;
  const reached = s.result?.reached.at(-1);
  let at = stops.findLastIndex((stop) => stop.state === 'did' && (reached === undefined || stop.name === reached));
  if (at < 0) at = 0;
  return stationAt(s.line, at);
}

// The parts of the page

const rideNumber = (s: Snapshot) => {
  const { rides } = s.lines.find((line) => line.id === s.line.manifest.id)!;
  return s.week[s.today]!.state === 'done' ? rides : rides + 1;
};

function headline(s: Snapshot): { title: (string | HTMLElement)[]; text: (string | HTMLElement)[] } {
  const { lang } = s.line.manifest;
  const named = (name: string) => courseText('span', name, lang);
  const next = nextStop(s.line)?.name;
  const result = s.phase === 'arrived' ? s.result : undefined;
  if (result) return arrivalHeadline(result, next === undefined ? undefined : named(next), named);
  const title = next === undefined ? ['You’ve reached the end of the line.'] : ['Next stop: ', named(next)];
  const today = s.week[s.today]!.state;
  if (s.phase === 'due') return { title, text: [`Your PC opens after a ${NUMBERS[s.settings.minutes]}-minute ride.`] };
  // With nothing learnt yet there is nothing to practise, and an extra ride teaches the next stop.
  const extra = s.line.words.length > 0 ? ' Extra rides don’t use up tomorrow’s.' : '';
  if (today === 'skipped') return { title, text: [`You skipped today.${extra}`] };
  if (today === 'done' && next !== undefined) return { title, text: ['Tomorrow: ', named(next), `.${extra}`] };
  const last = s.line.stops.findLast((stop) => stop.state === 'did')?.name;
  const where = last === undefined ? [] : [' You last stopped at ', named(last), '.'];
  return { title, text: [`Ride ${rideNumber(s)}.`, ...where] };
}

function arrivalHeadline(result: RideResult, next: HTMLElement | undefined, named: (name: string) => HTMLElement) {
  if (result.early) return { title: ['Right on time.'], text: ['Your place is saved. Tomorrow picks up where you stopped.'] };
  const reached = result.reached.at(-1);
  if (reached === undefined) return { title: [result.opensPc ? 'You’ve arrived.' : 'Ride over.'], text: ['Your place is saved.'] };
  const text = next ? [result.opensPc ? 'Tomorrow: ' : 'Next stop: ', next, '.'] : ['That was the last stop on the line.'];
  return { title: ['You’re here: ', named(reached)], text };
}

function head(s: Snapshot, context: ShellContext): HTMLElement {
  const { title, text } = headline(s);
  const go: HTMLElement[] = [];
  if (s.phase === 'arrived' && s.result!.opensPc) {
    go.push(button('Open My PC', { main: true, glyph: 'door', onclick: () => void openNow(context) }), h('span', { id: 'auto', 'aria-live': 'off' }));
  } else {
    const label = s.week[s.today]!.state === 'done' ? 'Ride Again' : 'Depart';
    go.push(button(label, { main: true, glyph: 'forward', onclick: () => context.depart() }));
  }
  const words = h('div', {}, h('h1', { tabindex: -1 }, ...title), h('p', {}, ...text));
  return h('div', { class: 'head' }, words, h('div', { class: 'go' }, ...go));
}

/** The stops round the current one, the line filled up to the train. */
function strip(s: Snapshot): HTMLElement {
  const { strip: stops, manifest } = s.line;
  const first = stops.findIndex((stop) => stop.state === 'next');
  const longest = Math.max(1, ...stops.map((stop) => [...stop.text].length));
  const items = stops.map((stop, i) => {
    const state = stop.state === 'next' && i !== first ? 'ahead' : stop.state;
    return h('li', { class: state }, courseText('b', stop.text, manifest.lang), h('i'));
  });
  const long = longest > 3;
  const list = h('ul', { class: long ? 'unit long' : 'unit', 'aria-label': 'Stops' }, ...items);
  list.style.setProperty('--n', String(stops.length));
  if (!long) list.style.setProperty('--cell', longest > 1 ? '56px' : '34px');
  const filled = (place: number) => Math.max(0, Math.min(1, (place - 0.5) / Math.max(1, stops.length - 1)));
  const to = first < 0 ? 1 : filled(first);
  list.style.setProperty('--p', String(to));
  // On arrival the line runs on to the new stop.
  if (s.phase === 'arrived' && s.result!.reached.length > 0 && first > 0) {
    list.style.setProperty('--p', String(filled(first - 1)));
    setTimeout(() => list.style.setProperty('--p', String(to)), 350);
  }
  return list;
}

const skipsText = (left: number) => (left ? `${left} ${left === 1 ? 'skip' : 'skips'} left` : 'No skips until Monday');

export function holes(left: number): HTMLElement {
  const hole = (gone: boolean) => h('i', { class: gone ? 'gone' : undefined });
  return h('span', { class: 'holes', 'aria-hidden': true }, hole(left < 2), hole(left < 1));
}

const skipsRow = (left: number, end: HTMLElement) => h('div', { class: 'skips' }, h('span', {}, skipsText(left)), end);

/** The last part of the weekly ticket: the skips, and the question before one is used. */
function skips(s: Snapshot, context: ShellContext): HTMLElement {
  const left = s.skipsLeft;
  if (s.phase !== 'due' || left === 0) return skipsRow(left, holes(left));
  const open = h('button', { type: 'button', class: 'textbtn' }, 'Skip Today');
  const row = skipsRow(left, open);
  open.onclick = () => askSkip(context, row, open, left);
  return row;
}

function askSkip(context: ShellContext, row: HTMLElement, open: HTMLElement, left: number) {
  const after = left - 1;
  const text = h('p', {}, `It won’t be made up later. You’ll have ${after ? `${after} skip` : 'no skips'} left until Monday.`);
  const keep = () => {
    ask.replaceWith(row);
    open.focus();
  };
  const take = async () => {
    for (const each of [yes, stay]) each.setAttribute('aria-disabled', 'true');
    let next: Snapshot;
    try {
      next = await app.skip();
    } catch (error) {
      text.textContent = plain(error);
      announce(plain(error));
      stay.removeAttribute('aria-disabled');
      return stay.focus();
    }
    const card = ask.closest<HTMLElement>('.tk')!;
    // The buttons are about to go, and focus must not go with them.
    ask.closest('.page')!.querySelector('h1')!.focus({ preventScroll: true });
    ask.replaceWith(skipsRow(next.skipsLeft, holes(next.skipsLeft)));
    snd.punch();
    kick(card, 's', -1.2, 500, 15);
    // Just after main has opened the PC, so that the punched hole stays in sight until then.
    setTimeout(() => void context.refresh(), 1000);
  };
  const yes = button('Skip Today', { onclick: () => void take() });
  const stay = button('Keep My Ride', { onclick: keep });
  const ask = h('div', { class: 'ask' }, h('strong', {}, 'Skip today’s ride?'), text, yes, stay);
  ask.onkeydown = (event) => {
    if (event.key === 'Escape' && stay.getAttribute('aria-disabled') !== 'true') keep();
  };
  row.replaceWith(ask);
  snd.tap();
  set(ask, { y: 14, o: 0 });
  spring(ask, { y: 0, o: 1 }, 300, 24);
  stay.focus({ preventScroll: true });
  announce(`${ask.querySelector('strong')!.textContent} ${text.textContent}`);
  // Only as far as the question needs, so that the heading stays in sight where it can.
  ask.scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' });
}

function pass(s: Snapshot, context: ShellContext): HTMLElement {
  const days = s.week.map(({ label, state }, i) => {
    // Today stays marked until it is ridden or skipped.
    const now = state === 'today' && i === s.today;
    const kind = state === 'done' ? 'did' : now ? 'now' : state === 'today' || state === 'later' ? undefined : state;
    return h('span', { class: kind }, label, h('i'), h('span', { class: 'sr' }, DAY_WORDS[state]));
  });
  const top = h('small', {}, h('span', {}, `Commuter pass, ${s.line.manifest.lineName}`), h('span', {}, `Ride ${rideNumber(s)}`));
  return h('div', { class: 'tk pass' }, top, h('div', { class: 'week' }, ...days), skips(s, context));
}

/** How many days off a "comes back" text is, to put the soonest first. */
function daysOff(when: string, today: number): number {
  if (when === 'Today') return 0;
  if (when === 'Tomorrow') return 1;
  const day = WEEKDAYS.indexOf(when);
  // The names count from Sunday, the snapshot's day from Monday.
  return day < 0 ? 7 : (day - (today + 1) + 7) % 7 || 7;
}

function comingBack(s: Snapshot): HTMLElement {
  const { lang } = s.line.manifest;
  const soonest = [...s.line.words].sort((a, b) => daysOff(a.comesBack, s.today) - daysOff(b.comesBack, s.today)).slice(0, 4);
  const rows = soonest.map((word) =>
    h('li', {}, h('span', {}, courseText('b', word.text, lang), word.meaning), h('span', {}, word.comesBack)));
  const list = rows.length ? h('ul', { class: 'due' }, ...rows) : h('p', {}, 'Nothing yet. What you meet on a ride comes back here.');
  return h('section', {}, h('h2', {}, 'Coming Back Next'), list);
}

function todaysTickets(s: Snapshot, result: RideResult): HTMLElement {
  const tickets = result.tickets.map(({ text, meaning, correct }) =>
    h('li', { class: correct ? 'tk punched' : 'tk' }, courseText('strong', text, s.line.manifest.lang), h('small', {}, correct ? meaning : 'again tomorrow')));
  return h('section', {}, h('h2', {}, 'Today’s Tickets'), h('ul', { class: 'got' }, ...tickets));
}

export function todayPage(s: Snapshot, context: ShellContext): Page {
  const canvas = h('canvas', { role: 'img', 'aria-label': `The view from the ${s.line.manifest.lineName}` }) as HTMLCanvasElement;
  const earned = s.phase === 'arrived' && s.result!.tickets.length > 0 ? todaysTickets(s, s.result!) : comingBack(s);
  const content = [
    head(s, context),
    h('div', { class: 'hero' }, canvas),
    strip(s),
    h('div', { class: 'cols' }, h('section', {}, h('h2', {}, 'This Week'), pass(s, context)), earned),
  ];
  if (s.locked) content.push(h('p', { class: 'note' }, 'Emergency? Ctrl+Alt+Del always works, even mid-ride.'));
  return {
    content,
    mounted() {
      const { scene } = context;
      scene.show(canvas);
      if (s.phase === 'arrived') {
        scene.settle(1, 0);
        scene.stopAt(arrivalStation(s));
      } else scene.settle(s.week[s.today]!.state === 'done' ? 1 : 0.36, 150);
      paintCountdown();
      announce([...document.querySelectorAll('.head h1, .head p')].map((each) => each.textContent).join(' '));
    },
  };
}
