// The end of a ride: one sign that says it is done and what it was about, and the one thing to do next.
// The words are there for who asks for them.
import type { RideResult, Snapshot } from '../../shared/types.ts';
import { app } from '../bridge.ts';
import { announce, button, courseText, h } from '../dom.ts';
import { bringIn, part, shake } from '../lessons/parts.ts';
import { set } from '../motion.ts';
import { snd } from '../sound.ts';
import { t } from '../text/index.ts';
import { paintClock } from './ride.ts';

/** How long until the PC opens by itself, and how long once the words are being read. Main opens it after a minute whatever happens. */
const OPEN_AFTER = 12;
const READING = 40;
/** A press meant for the last question does not count here. */
const GUARD_MS = 250;

let timer: ReturnType<typeof setInterval> | undefined;
let left = 0;

export function stopCountdown(): void {
  clearInterval(timer);
  timer = undefined;
}

function startCountdown(open: () => void) {
  stopCountdown();
  left = OPEN_AFTER;
  const paint = () => paintClock(left, t().today.opensIn);
  timer = setInterval(() => {
    left--;
    if (left <= 0) open();
    else paint();
  }, 1000);
  paint();
}

/** One line: what was new, or else what was practised, and what comes back. */
function summary({ items }: RideResult): string {
  const words = t().today;
  if (items.length === 0) return words.placeSaved;
  const fresh = items.filter((item) => item.fresh);
  const about = fresh.length ? fresh : items;
  const signs = about.filter((item) => item.kind === 'character').length;
  const missed = items.filter((item) => item.missed).length;
  const did = words[fresh.length ? 'learnt' : 'practised'](signs, about.length - signs);
  return `${did} ${missed ? words.again(missed) : words.allRight}`;
}

/** Everything the ride asked about, each once, what comes back tomorrow first. */
function wordList({ items }: RideResult, lang: string): HTMLElement {
  const rank = (item: RideResult['items'][number]) => (item.missed ? 0 : item.fresh ? 1 : 2);
  const rows = [...items].sort((a, b) => rank(a) - rank(b)).map((item) => {
    const tomorrow = item.missed ? h('em', {}, t().today.againTomorrow) : null;
    const read = item.reading === item.text ? '' : item.reading;
    return h('li', {}, courseText('b', item.text, lang), h('span', {}, read), h('span', {}, item.kind === 'character' ? '' : item.meaning, tomorrow));
  });
  return h('ul', { class: 'learnt', tabindex: 0, 'aria-label': t().today.theWords }, ...rows);
}

/** `leave` goes on to Today, once the PC is open or where there was none to open. */
export function showEnding(s: Snapshot, o: { opened(): Promise<void>; leave(): void }): void {
  const result = s.result!;
  const words = t().today;
  const ui = part('#ui').dataset;
  const done = result.complete && !result.extra && s.week[s.today]!.state === 'done';
  const title = done ? words.doneToday : words.rideOver;
  const line = h('p', {}, summary(result));
  let opening = false;

  const open = async () => {
    if (opening) return;
    opening = true;
    stopCountdown();
    paintClock(undefined);
    snd.open();
    try {
      await app.openPc();
    } catch (error) {
      console.warn(error);
      // The sign may have made way for the words.
      part('#face').replaceChildren(h('h1', { tabindex: -1 }, title), h('p', {}, words.notOpened));
      announce(words.notOpened);
      opening = false;
      return;
    }
    await o.opened();
  };

  const go = result.opensPc
    ? button(words.openPc, { main: true, glyph: 'door', onclick: () => void open() })
    : button(words.toToday, { main: true, glyph: 'forward', onclick: o.leave });
  go.id = 'next';
  const see = button(words.seeWords, {
    onclick: () => {
      const list = wordList(result, s.line.manifest.lang);
      part('#face').replaceChildren(h('h1', { class: 'sr', tabindex: -1 }, title), list);
      see.remove();
      shake(true);
      if (timer) left = Math.max(left, READING);
      list.focus({ preventScroll: true });
    },
  });

  part('.sign').classList.remove('ok', 'no');
  part('#win').classList.remove('misted');
  part('#face').replaceChildren(h('h1', { tabindex: -1 }, title), line);
  part('#msg').replaceChildren();
  part('#sill').replaceChildren(...(result.items.length ? [go, see] : [go]));
  set(part('.sign'), { x: 0, s: 1 });
  for (const name of ['type', 'item', 'key', 'ready']) delete ui[name];
  ui.state = 'over';
  setTimeout(() => {
    if (ui.state === 'over') ui.ready = '';
  }, GUARD_MS);
  bringIn();
  snd.good();
  announce(`${title} ${line.textContent}`);
  go.focus({ preventScroll: true });
  if (result.opensPc) startCountdown(() => void open());
  else paintClock(undefined);
}
