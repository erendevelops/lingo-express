// The app's own controls: the driver's lever and the switch with a train. No default browser controls.
import { h, svg } from './dom.ts';
import { set, spring } from './motion.ts';
import { snd } from './sound.ts';
import { LANGUAGE_CHOICE, t, ui, UI_NAMES } from './text/index.ts';
import type { Ui } from '../shared/types.ts';

const LOWEST = 5;
const HIGHEST = 10;
/** Where the lever turns, from its left edge. The control is no wider than what is drawn. */
const CENTRE = 120;
/** How long after the last key press the lever counts as come to rest. */
const REST_MS = 500;
const clampMinutes = (n: number) => Math.max(LOWEST, Math.min(HIGHEST, n));
/** The angle of the lever at so many minutes. */
const angle = (n: number) => -55 + (n - LOWEST) * 22;

/** A control that can also be told what to show, without saying that it changed. */
export type Control<T> = HTMLElement & { show(value: T): void };

/**
 * The ride length, clicking into each minute. `onchange` hears every notch; `onrest` hears where the lever
 * was left: when it is let go, shortly after the last key press, or when it loses the focus.
 */
export function lever(minutes: number, onchange: (minutes: number) => void, onrest?: (minutes: number) => void): Control<number> {
  let value = clampMinutes(minutes);
  let rested = value;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const rest = () => {
    clearTimeout(waiting);
    if (value === rested) return;
    rested = value;
    onrest?.(value);
  };
  const space = 'http://www.w3.org/2000/svg';
  const arc = svg([], { box: '30 0 240 156', name: 'arc' });
  for (const [d, stroke, width] of [['M62 72A112 112 0 0 1 238 72', '#b5c2bb', '10'], ['M96 142h108', '#0d1a16', '12']] as const) {
    const path = document.createElementNS(space, 'path');
    for (const [name, each] of Object.entries({ d, stroke, 'stroke-width': width })) path.setAttribute(name, each);
    arc.append(path);
  }
  const arm = h('span', { class: 'arm' });
  const numbers = Array.from({ length: HIGHEST - LOWEST + 1 }, (_, i) => {
    const n = LOWEST + i;
    const a = (angle(n) * Math.PI) / 180;
    const label = h('b', { 'data-n': n }, String(n));
    label.style.left = `${CENTRE + Math.sin(a) * 134}px`;
    label.style.top = `${136 - Math.cos(a) * 122}px`;
    return label;
  });
  const el = h('div', { class: 'lever', role: 'slider', tabindex: 0, 'aria-label': t().controls.rideLength, 'aria-valuemin': LOWEST, 'aria-valuemax': HIGHEST }, arc, arm, ...numbers);

  const paint = (first: boolean) => {
    el.setAttribute('aria-valuenow', String(value));
    el.setAttribute('aria-valuetext', t().controls.minutes(value));
    for (const label of numbers) label.classList.toggle('on', Number(label.dataset.n) === value);
    if (first) set(arm, { r: angle(value) });
    else spring(arm, { r: angle(value) }, 520, 21);
  };
  const aim = (n: number) => {
    if (n === value) return;
    value = n;
    paint(false);
    snd.punch();
    onchange(value);
  };
  paint(true);

  let holding = false;
  const at = (event: PointerEvent) => {
    const box = el.getBoundingClientRect();
    const degrees = (Math.atan2(event.clientX - box.left - CENTRE, box.top + 136 - event.clientY) * 180) / Math.PI;
    aim(clampMinutes(Math.round((degrees + 55) / 22) + LOWEST));
  };
  el.onpointerdown = (event) => {
    holding = true;
    // Refused when the pointer is already gone. The lever works without it.
    try {
      el.setPointerCapture(event.pointerId);
    } catch (error) {
      console.warn(error);
    }
    at(event);
  };
  el.onpointermove = (event) => {
    if (holding) at(event);
  };
  el.onpointerup = el.onpointercancel = () => {
    holding = false;
    rest();
  };
  el.onblur = rest;
  el.onkeydown = (event) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (!step && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    aim(step ? clampMinutes(value + step) : event.key === 'Home' ? LOWEST : HIGHEST);
    clearTimeout(waiting);
    waiting = setTimeout(rest, REST_MS);
  };
  const show = (n: number) => {
    clearTimeout(waiting);
    value = rested = clampMinutes(n);
    paint(false);
  };
  return Object.assign(el, { show });
}

/** A train running between two stops, with On or Off in words. */
export function toggle(label: string, on: boolean, onchange: (on: boolean) => void): Control<boolean> {
  let value = on;
  const knob = h('span', { class: 'kn' });
  const word = h('span', { class: 'tx' });
  const el = h('button', { type: 'button', class: 'sw', role: 'switch', 'aria-label': label }, h('span', { class: 'tr' }, knob), word);
  const paint = (first: boolean) => {
    el.setAttribute('aria-checked', String(value));
    word.textContent = t().controls[value ? 'on' : 'off'];
    const x = value ? 62 : 0;
    if (first) set(knob, { x });
    else spring(knob, { x }, 210, 17);
  };
  paint(true);
  el.onclick = () => {
    value = !value;
    onchange(value);
    paint(false);
    snd.clack(1.4);
  };
  const show = (next: boolean) => {
    value = next;
    paint(false);
  };
  return Object.assign(el, { show });
}

/**
 * The language of the interface, each named in itself. A radio group: the arrows move the choice.
 * The page is drawn again in the language chosen, so the control is only ever made showing it.
 */
export function languageChoice(onchange: (ui: Ui) => void): Control<Ui> {
  let value = ui();
  const each: Ui[] = ['tr', 'en'];
  const buttons = each.map((id) => h('button', { type: 'button', role: 'radio', lang: id, 'data-ui': id }, UI_NAMES[id]));
  const paint = () => buttons.forEach((button, i) => {
    button.setAttribute('aria-checked', String(each[i] === value));
    button.tabIndex = each[i] === value ? 0 : -1;
  });
  const pick = (next: Ui) => {
    if (next === value) return;
    value = next;
    paint();
    snd.tap();
    onchange(value);
  };
  buttons.forEach((button, i) => (button.onclick = () => pick(each[i]!)));
  const el = h('div', { class: 'tabs tongues', role: 'radiogroup', 'aria-label': LANGUAGE_CHOICE }, ...buttons);
  el.onkeydown = (event) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const at = (buttons.indexOf(document.activeElement as HTMLElement) + step + each.length) % each.length;
    buttons[at]!.focus();
    pick(each[at]!);
  };
  paint();
  const show = (next: Ui) => {
    value = next;
    paint();
  };
  return Object.assign(el, { show });
}
