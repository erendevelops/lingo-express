// Today: the next stop, the window, the strip of stops, the commuter pass and what comes back. After a
// ride it shows where the train got to and what was earned.
import type { LineInfo, RideResult, Snapshot } from '../../shared/types.ts';
import { app, plain } from '../bridge.ts';
import { announce, backOn, button, courseText, h } from '../dom.ts';
import { calm, kick, set, spring } from '../motion.ts';
import type { Station } from '../scene.ts';
import type { Page, ShellContext } from '../shell.ts';
import { snd } from '../sound.ts';
import { t } from '../text/index.ts';

const COUNTDOWN_SECONDS = 12;

// The countdown to the PC opening, which outlasts the page it is shown on.

let countdown: { left: number; timer: ReturnType<typeof setInterval> | undefined; failed?: boolean } | undefined;

function paintCountdown() {
  const label = document.getElementById('auto');
  if (!label || !countdown) return;
  label.textContent = countdown.failed ? t().today.notOpened : countdown.timer ? t().today.opensIn(countdown.left) : '';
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
    if (countdown) countdown.failed = true;
    announce(t().today.notOpened);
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

function headline(s: Snapshot): { title: (string | Node)[]; text: (string | Node)[] } {
  const { lang } = s.line.manifest;
  const named = (name: string) => courseText('span', name, lang);
  const words = t().today;
  const next = nextStop(s.line)?.name;
  const result = s.phase === 'arrived' ? s.result : undefined;
  if (result) return arrivalHeadline(result, next === undefined ? undefined : named(next), named);
  const title = next === undefined ? [words.endOfLine] : words.nextStop(named(next));
  const today = s.week[s.today]!.state;
  if (s.phase === 'due') return { title, text: [words.due(s.settings.minutes)] };
  // With nothing learnt yet there is nothing to practise, and an extra ride teaches the next stop.
  const extra = s.line.words.length > 0;
  if (today === 'skipped') return { title, text: [words.skipped(extra)] };
  if (today === 'done' && next !== undefined) return { title, text: words.tomorrow(named(next), extra) };
  const last = s.line.stops.findLast((stop) => stop.state === 'did')?.name;
  return { title, text: last === undefined ? [words.rideAhead(rideNumber(s))] : words.rideAfter(rideNumber(s), named(last)) };
}

function arrivalHeadline(result: RideResult, next: HTMLElement | undefined, named: (name: string) => HTMLElement) {
  const words = t().today;
  if (result.early) return { title: [words.onTime], text: [words.placeSavedEarly] };
  const reached = result.reached.at(-1);
  if (reached === undefined) return { title: [result.opensPc ? words.arrived : words.rideOver], text: [words.placeSaved] };
  const text = next ? words[result.opensPc ? 'tomorrowStop' : 'nextStopSentence'](next) : [words.lastStop];
  return { title: words.youAreHere(named(reached)), text };
}

function head(s: Snapshot, context: ShellContext): HTMLElement {
  const { title, text } = headline(s);
  const go: HTMLElement[] = [];
  if (s.phase === 'arrived' && s.result!.opensPc) {
    go.push(button(t().today.openPc, { main: true, glyph: 'door', onclick: () => void openNow(context) }), h('span', { id: 'auto', 'aria-live': 'off' }));
  } else {
    const label = t().today[s.week[s.today]!.state === 'done' ? 'rideAgain' : 'depart'];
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
  const list = h('ul', { class: long ? 'unit long' : 'unit', 'aria-label': t().today.stops }, ...items);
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

export function holes(left: number): HTMLElement {
  const hole = (gone: boolean) => h('i', { class: gone ? 'gone' : undefined });
  return h('span', { class: 'holes', 'aria-hidden': true }, hole(left < 2), hole(left < 1));
}

const skipsRow = (left: number, end: HTMLElement) => h('div', { class: 'skips' }, h('span', {}, t().today.skipsLeft(left)), end);

/** The last part of the weekly ticket: the skips, and the question before one is used. */
function skips(s: Snapshot, context: ShellContext): HTMLElement {
  const left = s.skipsLeft;
  if (s.phase !== 'due' || left === 0) return skipsRow(left, holes(left));
  const open = h('button', { type: 'button', class: 'textbtn' }, t().today.skipToday);
  const row = skipsRow(left, open);
  open.onclick = () => askSkip(context, row, open, left);
  return row;
}

function askSkip(context: ShellContext, row: HTMLElement, open: HTMLElement, left: number) {
  const after = left - 1;
  const text = h('p', {}, t().today.skipWarning(after));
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
  const yes = button(t().today.skipToday, { onclick: () => void take() });
  const stay = button(t().today.keepRide, { onclick: keep });
  const ask = h('div', { class: 'ask' }, h('strong', {}, t().today.skipQuestion), text, yes, stay);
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
  const days = s.week.map(({ state }, i) => {
    // Today stays marked until it is ridden or skipped.
    const now = state === 'today' && i === s.today;
    const kind = state === 'done' ? 'did' : now ? 'now' : state === 'today' || state === 'later' ? undefined : state;
    return h('span', { class: kind }, t().today.weekLabels[i]!, h('i'), h('span', { class: 'sr' }, t().today.dayStates[state]));
  });
  const top = h('small', {}, h('span', {}, t().today.pass(s.line.manifest.lineName)), h('span', {}, t().shell.ride(rideNumber(s))));
  return h('div', { class: 'tk pass' }, top, h('div', { class: 'week' }, ...days), skips(s, context));
}

function comingBack(s: Snapshot): HTMLElement {
  const { lang } = s.line.manifest;
  const soonest = [...s.line.words].sort((a, b) => a.comesBack.days - b.comesBack.days).slice(0, 4);
  const rows = soonest.map((word) =>
    h('li', {}, h('span', {}, courseText('b', word.text, lang), word.meaning), h('span', {}, backOn(word.comesBack))));
  const list = rows.length ? h('ul', { class: 'due' }, ...rows) : h('p', {}, t().today.nothingYet);
  return h('section', {}, h('h2', {}, t().today.comingBack), list);
}

function todaysTickets(s: Snapshot, result: RideResult): HTMLElement {
  const tickets = result.tickets.map(({ text, meaning, correct }) =>
    h('li', { class: correct ? 'tk punched' : 'tk' }, courseText('strong', text, s.line.manifest.lang), h('small', {}, correct ? meaning : t().today.againTomorrow)));
  return h('section', {}, h('h2', {}, t().today.tickets), h('ul', { class: 'got' }, ...tickets));
}

export function todayPage(s: Snapshot, context: ShellContext): Page {
  const canvas = h('canvas', { role: 'img', 'aria-label': t().today.view(s.line.manifest.lineName) }) as HTMLCanvasElement;
  const earned = s.phase === 'arrived' && s.result!.tickets.length > 0 ? todaysTickets(s, s.result!) : comingBack(s);
  const content = [
    head(s, context),
    h('div', { class: 'hero' }, canvas),
    strip(s),
    h('div', { class: 'cols' }, h('section', {}, h('h2', {}, t().today.thisWeek), pass(s, context)), earned),
  ];
  if (s.locked) content.push(h('p', { class: 'note' }, t().today.emergency));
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
