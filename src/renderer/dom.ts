// Builds elements. Text always goes in as text nodes, so nothing from a pack can become markup.
import type { WordRow } from '../shared/types.ts';
import { kick, spring } from './motion.ts';
import { snd } from './sound.ts';

type Child = Node | string | null;

let due: ReturnType<typeof setTimeout> | undefined;

/** Has a screen reader say this. The region is emptied first, so that the same words are said again. */
export function announce(text: string): void {
  const region = document.getElementById('say')!;
  region.textContent = '';
  clearTimeout(due);
  due = setTimeout(() => void (region.textContent = text), 100);
}

/** Functions become handlers, `true` an empty attribute, and `false` or nothing leaves it out. */
export function h(tag: string, props: object = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (typeof value === 'function') (el as unknown as Record<string, unknown>)[name] = value;
    else if (name.startsWith('aria-') && value !== undefined) el.setAttribute(name, String(value));
    else if (value !== undefined && value !== null && value !== false) el.setAttribute(name, value === true ? '' : String(value));
  }
  el.append(...children.filter((child) => child !== null));
  return el;
}

/** A line drawing. `parts` are path data, each with a class of its own when it moves. */
export function svg(parts: (string | [d: string, name: string])[], o: { box?: string; width?: number; name?: string } = {}): SVGSVGElement {
  const space = 'http://www.w3.org/2000/svg';
  const el = document.createElementNS(space, 'svg');
  const attributes = { viewBox: o.box ?? '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': String(o.width ?? 3), 'aria-hidden': 'true' };
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
  if (o.name) el.setAttribute('class', o.name);
  for (const part of parts) {
    const [d, name] = typeof part === 'string' ? [part, ''] : part;
    const path = document.createElementNS(space, 'path');
    path.setAttribute('d', d);
    if (name) path.setAttribute('class', name);
    el.append(path);
  }
  return el;
}

/** Text of the course: marked with its language, and set as signs are when it is not in Latin letters. */
export function courseText(tag: string, text: string, lang: string, props: { class?: string } = {}): HTMLElement {
  const glyphs = /[^\u0000-\u024f\u2000-\u206f]/.test(text) ? ' glyphs' : '';
  return h(tag, { ...props, lang, class: `course-text${glyphs}${props.class ? ` ${props.class}` : ''}` }, text);
}

/** The symbol in the lit button: the arrow leans, the door opens. */
const GLYPHS = {
  forward: () => svg([['M4 12h15M13 5.5l6.5 6.5-6.5 6.5', 'fw']]),
  door: () => svg(['M12 4v16', ['M8.5 7L3.5 12l5 5', 'l'], ['M15.5 7l5 5-5 5', 'rr']]),
  check: () => svg(['M4.5 12.5l5 5L20 7']),
};

export function button(label: string, o: { main?: boolean; glyph?: 'forward' | 'door' | 'check'; onclick: () => void }): HTMLButtonElement {
  const bulb = o.glyph ? h('span', { class: 'bulb', 'aria-hidden': true }, GLYPHS[o.glyph]()) : null;
  // A button that is busy says so with aria-disabled and keeps the focus, which `disabled` would drop.
  const onclick = () => {
    if (el.getAttribute('aria-disabled') !== 'true') o.onclick();
  };
  const props = { type: 'button', class: o.main ? 'btn main' : 'btn', 'data-press': true, onclick };
  const el = h('button', props, bulb, label) as HTMLButtonElement;
  return el;
}

/** Everything marked `data-press` sinks under a finger, and bounces when pressed by key. */
export function installPress(): void {
  let held: HTMLElement | undefined;
  const pressable = (target: EventTarget | null) => (target as Element | null)?.closest?.<HTMLElement>('[data-press]');
  const release = () => {
    if (held) spring(held, { s: 1 }, 520, 15);
    held = undefined;
  };
  addEventListener('pointerdown', (event) => {
    const el = pressable(event.target);
    if (!el || (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return;
    held = el;
    spring(el, { s: 0.94 }, 1100, 46);
    snd.tap();
  });
  for (const end of ['pointerup', 'pointercancel', 'blur']) addEventListener(end, release);
  addEventListener('click', (event) => {
    const el = pressable(event.target);
    if (el?.isConnected && event.detail === 0) kick(el, 's', -2.2, 520, 15);
  });
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** When a word comes back: "Today", "Tomorrow", a weekday within the week, else the date. */
export function backOn({ days, date }: WordRow['comesBack']): string {
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return days <= 6 ? WEEKDAYS[new Date(year, month - 1, day).getDay()]! : `${day} ${MONTHS[month - 1]}`;
}
