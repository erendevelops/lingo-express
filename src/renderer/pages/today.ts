// Today: the next stop, the window, the line of stops, the commuter pass and what comes back. After a
// ride it says what was done.
import type { LineInfo, RideResult, Snapshot } from '../../shared/types.ts';
import { app, plain } from '../bridge.ts';
import { announce, backOn, button, courseText, h, svg } from '../dom.ts';
import { lineOfStops } from '../line.ts';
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

/** The station a ride ends at: the stop the train is at, or past the end the last one. */
export function arrivalStation(s: Snapshot): Station {
  const at = s.line.stops.findIndex((stop) => stop.state === 'next');
  return stationAt(s.line, at < 0 ? s.line.stops.length - 1 : at);
}

// The parts of the page

/** After a ride its own number, before one the next. */
const rideNumber = (s: Snapshot) => {
  const { rides } = s.lines.find((line) => line.id === s.line.manifest.id)!;
  return s.phase === 'arrived' ? rides : rides + 1;
};

function headline(s: Snapshot): { title: (string | Node)[]; text: (string | Node)[] } {
  const { lang } = s.line.manifest;
  const named = (name: string) => courseText('span', name, lang);
  const words = t().today;
  const result = s.phase === 'arrived' ? s.result : undefined;
  if (result) {
    // A free ride over 04:00 ends on a day that it was not ridden on.
    const title = result.complete && !result.extra && s.week[s.today]!.state === 'done' ? words.doneToday : words.rideOver;
    return { title: [title], text: summary(s, result, named) };
  }
  const next = nextStop(s.line)?.name;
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

/** What the ride did, by the names of the stops, or else by what it asked about. */
function summary(s: Snapshot, result: RideResult, named: (name: string) => HTMLElement): (string | Node)[] {
  const words = t().today;
  const { stops, place } = s.line;
  const stop = (id: string) => named(stops.find((each) => each.id === id)!.name);
  const parts: (string | Node)[][] = [];
  if (result.reached.length) parts.push(words.finished(result.reached.map(stop)));
  if (result.moved && place.stop) {
    const share = place.done / place.of;
    parts.push(words[share >= 0.85 ? 'nearly' : share >= 0.5 ? 'halfway' : 'started'](stop(place.stop)));
  }
  if (parts.length) {
    const did = words.did(parts, result.reached.length > 1);
    return place.stop ? did : [...did, ' ', words.lastStop];
  }
  if (result.items.length === 0) return [words.placeSaved];
  const signs = result.items.filter((item) => item.kind === 'character').length;
  return [words.practised(signs, result.items.length - signs)];
}

function head(s: Snapshot, context: ShellContext): HTMLElement {
  const { title, text } = headline(s);
  const go: HTMLElement[] = [];
  if (s.phase === 'arrived' && s.result!.opensPc) {
    go.push(button(t().today.openPc, { main: true, glyph: 'door', onclick: () => void openNow(context) }), h('span', { id: 'auto', 'aria-live': 'off' }));
  } else {
    const again = s.phase === 'arrived' || s.week[s.today]!.state === 'done';
    const label = t().today[again ? 'rideAgain' : 'depart'];
    go.push(button(label, { main: true, glyph: 'forward', onclick: () => context.depart() }));
  }
  const words = h('div', {}, h('h1', { tabindex: -1 }, ...title), h('p', {}, ...text));
  return h('div', { class: s.phase === 'arrived' ? 'head ridden' : 'head' }, words, h('div', { class: 'go' }, ...go));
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

const SIGNS_MS = 900;

/** Everything the ride asked about, each once. What was missed is set apart, whatever came after. */
function whatYouDid(s: Snapshot, result: RideResult): { el: HTMLElement; mounted(): void } {
  const { lang } = s.line.manifest;
  const words = t().today;
  const right = result.items.filter((item) => !item.missed);
  const missed = result.items.filter((item) => item.missed);
  const signs = right.filter((item) => item.kind === 'character').map((item) => h('li', {}, courseText('b', item.text, lang)));
  const learnt = right.filter((item) => item.kind !== 'character')
    .map((item) => h('li', {}, courseText('b', item.text, lang), item.meaning));
  const back = missed.map((item) =>
    h('li', {}, courseText('b', item.text, lang), h('span', {}, item.reading), h('span', {}, item.meaning)));
  const group = (kind: 'ok' | 'no', title: string, ...lists: (HTMLElement | null)[]) => {
    const mark = svg([kind === 'ok' ? 'M5 12.5l4.5 4.5L19 7.5' : 'M7 7l10 10M17 7L7 17'], { width: 4 }) as unknown as HTMLElement;
    return h('div', {}, h('h3', {}, h('span', { class: `dot ${kind}` }, mark), title), ...lists);
  };
  const list = (kind: string, items: HTMLElement[]) => (items.length ? h('ul', { class: kind }, ...items) : null);
  const groups = [
    right.length ? group('ok', words.rightFirst(right.length), list('signs', signs), list('wds', learnt)) : null,
    missed.length ? group('no', words.comeBack(missed.length), list('backs', back)) : null,
  ];
  const el = h('section', { class: 'sum' }, h('h2', {}, words.whatYouDid(result.extra)), ...groups.filter((each) => each !== null));
  return {
    el,
    mounted() {
      if (calm.matches) return;
      // The signs arrive one after another.
      [...signs, ...learnt, ...back].forEach((item, i) => {
        set(item, { y: 14, o: 0 });
        setTimeout(() => spring(item, { y: 0, o: 1 }, 320, 20), SIGNS_MS + i * 45);
      });
    },
  };
}

export function todayPage(s: Snapshot, context: ShellContext): Page {
  const canvas = h('canvas', { role: 'img', 'aria-label': t().today.view(s.line.manifest.lineName) }) as HTMLCanvasElement;
  const result = s.phase === 'arrived' ? s.result : undefined;
  const line = lineOfStops(s, { ridden: result !== undefined, reached: result?.reached ?? [] });
  const week = h('section', {}, h('h2', {}, t().today.thisWeek), pass(s, context));
  const did = result?.items.length ? whatYouDid(s, result) : undefined;
  const content = [
    head(s, context),
    h('div', { class: result ? 'hero low' : 'hero' }, canvas),
    line.el,
    // After a ride, what it did comes first.
    h('div', { class: 'cols' }, ...(did ? [did.el, week] : [week, comingBack(s)])),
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
      line.mounted();
      did?.mounted();
      paintCountdown();
      announce([...document.querySelectorAll('.head h1, .head p')].map((each) => each.textContent).join(' '));
    },
  };
}
