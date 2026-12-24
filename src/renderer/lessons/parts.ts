// What the lessons share: the sign on the window, its strip, and the answers under it.
import type { Pack } from '../../shared/types.ts';
import { courseText, h, svg } from '../dom.ts';
import { calm, kick, set, spring } from '../motion.ts';
import type { Scene } from '../scene.ts';
import { fitTickets } from '../ticket.ts';
import { t } from '../text/index.ts';
import type { LessonUi } from './lesson.ts';

export const part = (selector: string) => document.querySelector<HTMLElement>(selector)!;

/** Words of the course inside a sentence of the interface are marked as such where their letters give them away. */
function marked(text: string, lang: string): (string | HTMLElement)[] {
  return text.split(/([^\u0000-\u024f\u2000-\u206f]+)/).map((each, i) => (i % 2 ? courseText('span', each, lang) : each));
}

/** A line made of the interface's words and of words from the course. */
export function phrase(...each: (string | Node)[]): DocumentFragment {
  const fragment = document.createDocumentFragment();
  fragment.append(...each);
  return fragment;
}

const LAMPS = { ok: 'M5 12.5l4.5 4.5L19 7.5', no: 'M7 7l10 10M17 7L7 17' };

/** The strip of the sign: the question, then the verdict in the same place. The line under it is there only when it says something. */
export function message(title: Node | string, text: string, o: { lang: string; lamp?: 'ok' | 'no' }): void {
  const right = o.lamp === 'ok' ? h('span', { class: 'sr' }, t().lesson.correct) : null;
  const heading = h('h1', { tabindex: -1 }, title);
  const lamp = o.lamp ? (svg([LAMPS[o.lamp]], { width: 3.4 }) as unknown as HTMLElement) : null;
  const line = h('div', { class: 'said' }, ...[lamp, right, heading].filter((each) => each !== null));
  const sign = part('.sign');
  sign.classList.toggle('ok', o.lamp === 'ok');
  sign.classList.toggle('no', o.lamp === 'no');
  part('#msg').replaceChildren(line);
  note(text, o.lang);
}

/** The small line of the strip. Without a text there is none. */
export function note(text: string, lang: string): void {
  part('#msg p')?.remove();
  if (text) part('#msg').append(h('p', {}, ...marked(text, lang)));
}

/** What the strip says, for a screen reader. */
export const spoken = () => [...part('#msg').querySelectorAll('.said, p')].map((each) => each.textContent).join(' ');

/** A word of the course or a meaning, as large as the sign allows. */
export function big(word: HTMLElement): HTMLElement {
  word.classList.add('big');
  if ([...word.textContent!].length > 14) word.classList.add('long');
  return word;
}

/** The line under the word, which keeps its place while it is blank. */
export function reveal(text: string): void {
  const line = part('#face .rd');
  line.textContent = text;
  set(line, { y: 12, o: 0 });
  spring(line, { y: 0, o: 1 }, 300, 22);
}

/** A sign with one word on it and a blank line under that. */
export function wordSign(word: HTMLElement): void {
  part('#face').replaceChildren(big(word), h('div', { class: 'rd' }));
  fitTickets();
}

/** A new item: the word, how it is read where that says more, and on the strip what it means. */
export function newSign(pack: Pack, id: string): (string | Node)[] {
  const { text, reading, meaning, kind, note: more } = pack.items[id]!;
  const { lang } = pack.manifest;
  const sound = `“${reading}”`;
  const read = kind === 'character' || reading === text ? '' : reading;
  const strip = kind === 'character' ? sound : meaning;
  wordSign(courseText('div', text, lang));
  part('#face .rd').textContent = read;
  message(strip, more ? more.charAt(0).toUpperCase() + more.slice(1) : '', { lang });
  return [courseText('span', text, lang), '. ', ...(read ? [read, '. '] : []), spoken()];
}

/** The sign comes in from the side the train is going to, and the scenery behind it goes out of focus. */
export function bringIn(): void {
  const stage = part('.stage');
  part('#win').classList.add('quiet');
  set(stage, { x: calm.matches ? 0 : innerWidth, o: 1 });
  spring(stage, { x: 0 }, 95, 17);
}

/** How long a sign takes to be out of the window. */
export const LEAVE_MS = 480;
const LEAVE_SPEED = 1100;

/** The train moves on: the sign stays behind and the scenery is clear again. */
export function moveOn(scene: Scene): void {
  part('#win').classList.remove('quiet');
  spring(part('.stage'), { x: -innerWidth }, 60, 16);
  if (calm.matches) set(part('.stage'), { x: 0, o: 0 });
  scene.fog(false);
  scene.cruise(LEAVE_SPEED);
}

/** An answer goes up into the strip when it was right, and falls when it was not. The others make way. */
export function resolvePicks(picks: HTMLElement[], picked: HTMLElement[], correct: boolean): void {
  for (const each of picks) {
    if (!picked.includes(each)) spring(each, { y: 24, o: 0 }, 260, 24);
    else if (correct) spring(each, { y: -110, o: 0, s: 0.8 }, 200, 22);
    else spring(each, { y: 300, r: 16, o: 0 }, 70, 12);
  }
}

/** The sign takes a verdict as a push. */
export function shake(ok: boolean): void {
  if (ok) kick(part('.sign'), 's', 1.4, 300, 14);
  else kick(part('.sign'), 'x', 900, 420, 12);
}

/** The answers rise into place one after another. */
export function deal({ tiles, later }: Pick<LessonUi, 'tiles' | 'later'>, ...items: HTMLElement[]): void {
  tiles.replaceChildren(...items);
  items.forEach((item, i) => {
    if (calm.matches) return;
    set(item, { y: 40, o: 0 });
    later(() => spring(item, { y: 0, o: 1 }, 260, 21), 120 + i * 45);
  });
}
