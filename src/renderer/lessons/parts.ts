// What the lessons share: the line of text under the window, the station sign and the row of tickets.
import type { Pack, Verdict } from '../../shared/types.ts';
import { courseText, h, svg } from '../dom.ts';
import { calm, set, spring } from '../motion.ts';
import type { Scene, Station } from '../scene.ts';
import type { LessonUi } from './lesson.ts';

export const part = (selector: string) => document.querySelector<HTMLElement>(selector)!;

export const BACK_TOMORROW = 'It’s back tomorrow.';
export const sentences = (...each: (string | undefined)[]) => each.filter(Boolean).join(' ');
/** What a verdict has to say beyond right or wrong. */
export function said({ reason, spelling, order }: Verdict): string | undefined {
  if (spelling) {
    const { kind, text } = spelling;
    if (kind === 'full') return `The full spelling is “${text}”.`;
    return kind === 'nearly' ? `Nearly: it’s written “${text}”.` : `It’s written “${text}”.`;
  }
  return order === undefined ? reason : `The order is “${order}”.`;
}
export const capital = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

/** Said to a screen reader where the lamp and the colours say it to the eye. */
export const saidRight = () => h('span', { class: 'sr' }, 'Correct. ');

/** Words of the course inside an English sentence are marked as such where their letters give them away. */
function marked(text: string, lang: string): (string | HTMLElement)[] {
  return text.split(/([^\u0000-\u024f\u2000-\u206f]+)/).map((each, i) => (i % 2 ? courseText('span', each, lang) : each));
}

/** A heading made of English and of words from the course. */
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

/** What a station sign is called for those who cannot see it. Never how it is read: that is the question. */
export const signLabel = (text: string) => `A station sign reading ${text}`;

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
  win.setAttribute('aria-label', signLabel(pack.items[id]!.text));
  void scene.arriveAt(stationFor(pack, id));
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
