// What the lessons share: the line of text under the window, the station sign and the row of tickets.
import type { Pack, Verdict } from '../../shared/types.ts';
import { courseText, h, svg } from '../dom.ts';
import { calm, set, spring } from '../motion.ts';
import type { Scene, Station } from '../scene.ts';
import { fitTickets } from '../ticket.ts';
import type { LessonUi } from './lesson.ts';
import { t } from '../text/index.ts';

export const part = (selector: string) => document.querySelector<HTMLElement>(selector)!;

export const sentences = (...each: (string | undefined)[]) => each.filter(Boolean).join(' ');
/** What a verdict has to say beyond right or wrong. */
export function said({ reason, spelling, order }: Verdict): string | undefined {
  const words = t().lesson;
  if (spelling) return words[spelling.kind === 'full' ? 'fullSpelling' : spelling.kind](spelling.text);
  return order === undefined ? reason : words.order(order);
}

/** Said to a screen reader where the lamp and the colours say it to the eye. */
export const saidRight = () => h('span', { class: 'sr' }, t().lesson.correct);

/** Words of the course inside a sentence of the interface are marked as such where their letters give them away. */
function marked(text: string, lang: string): (string | HTMLElement)[] {
  return text.split(/([^\u0000-\u024f\u2000-\u206f]+)/).map((each, i) => (i % 2 ? courseText('span', each, lang) : each));
}

/** A heading made of the interface's words and of words from the course. */
export function phrase(...each: (string | Node)[]): DocumentFragment {
  const fragment = document.createDocumentFragment();
  fragment.append(...each);
  return fragment;
}

const LAMPS = { ok: 'M5 12.5l4.5 4.5L19 7.5', no: 'M7 7l10 10M17 7L7 17' };

/** The line under the window: a heading, what goes with it, and at most one lamp and one button. */
export function message(title: Node | string, text: string, o: { lang: string; lamp?: 'ok' | 'no'; button?: HTMLElement }): void {
  const heading = h('h1', { tabindex: -1 }, title);
  const lamp = o.lamp ? h('span', { class: `lamp ${o.lamp}`, 'aria-hidden': true }, svg([LAMPS[o.lamp]], { width: 3.2 }) as unknown as HTMLElement) : null;
  part('#msg').replaceChildren(...[lamp, h('div', {}, heading, h('p', {}, ...marked(text, o.lang))), o.button].filter((each) => !!each) as HTMLElement[]);
  if (!lamp) return;
  set(lamp, { s: 0.2 });
  spring(lamp, { s: 1 }, 420, 14);
}

/** What the line under the window says, for a screen reader. */
export const spoken = () => [...part('#msg').querySelectorAll('h1, p')].map((each) => each.textContent).join(' ');

/** A station named after an item, between the stops either side of the one that teaches it. */
function stationFor(pack: Pack, id: string): Station {
  const stops = pack.units.flatMap((unit) => unit.stops);
  const at = stops.findIndex((stop) => stop.items.includes(id));
  const { text, reading } = pack.items[id]!;
  return { text, reading, before: stops[at - 1]?.name, after: stops[at + 1]?.name };
}

/** The train pulls in to the sign. Its reading stays blank until it is revealed. */
export function pullIn(win: HTMLElement, scene: Scene, pack: Pack, id: string): void {
  win.setAttribute('role', 'img');
  // Never how it is read: that is the question.
  win.setAttribute('aria-label', t().lesson.sign(pack.items[id]!.text));
  void scene.arriveAt(stationFor(pack, id));
}

/**
 * A new item on a sign of its own over the window: the item, how it is read where that says more, and what
 * it means unless it is a character. Answers with what is on it, in the order it is said.
 */
export function newSign({ win, later }: Pick<LessonUi, 'win' | 'later'>, pack: Pack, id: string): (string | Node)[] {
  const { text, reading, meaning, kind } = pack.items[id]!;
  const { lang } = pack.manifest;
  const read = reading === text ? undefined : reading;
  const means = kind === 'character' ? undefined : meaning;
  const name = courseText('b', text, lang);
  const band = means === undefined ? null : h('div', { class: 'mean' }, means);
  const plate = h('div', { class: 'plate' }, name, read === undefined ? null : h('div', { class: 'rd' }, read), band && h('div', { class: 'band' }, band));
  // About how wide the item is for its size, so that a long one is set smaller.
  plate.style.setProperty('--ems', String([...text].length * (name.classList.contains('glyphs') ? 1.05 : 0.6)));
  win.setAttribute('role', 'img');
  win.setAttribute('aria-label', [text, read, means].filter(Boolean).join(', '));
  win.append(h('div', { class: 'bill' }, plate));
  // The width above is a guess: some letters are wider.
  fitTickets();
  set(plate, { s: 0.7, o: 0 });
  spring(plate, { s: 1, o: 1 }, 260, 19);
  if (band && !calm.matches) {
    set(band, { y: -band.offsetHeight });
    later(() => spring(band, { y: 0 }, 260, 28), 150);
  }
  return [courseText('span', text, lang), read, means].filter((each) => each !== undefined);
}

/** Tickets and buttons land on the ledge one after another. */
export function deal({ tiles: ledge, later }: Pick<LessonUi, 'tiles' | 'later'>, ...items: HTMLElement[]): void {
  ledge.replaceChildren(...items);
  items.forEach((item, i) => {
    if (calm.matches) return;
    set(item, { y: 46, o: 0, r: (i % 3) * 3 - 3 });
    later(() => spring(item, { y: 0, o: 1, r: 0 }, 260, 19), 50 + i * 45);
  });
}
