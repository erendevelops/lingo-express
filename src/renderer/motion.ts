// Springs for everything you touch, and the one frame loop that everything that moves shares.
export type Channel = 'x' | 'y' | 's' | 'r' | 'o';
type Values = Partial<Record<Channel, number>>;
/** Position, speed, target, stiffness and damping. */
interface Spring { p: number; v: number; t: number; k: number; c: number }

const REST: Record<Channel, number> = { x: 0, y: 0, s: 1, r: 0, o: 1 };
const STEP = 0.004;

export const calm: { readonly matches: boolean } = matchMedia('(prefers-reduced-motion: reduce)');

const springs = new WeakMap<HTMLElement, Partial<Record<Channel, Spring>>>();
const moving = new Set<HTMLElement>();
const listeners = new Set<(dt: number) => void>();
let drawing = true;
let frame = 0;
let last = 0;

function channels(el: HTMLElement) {
  let own = springs.get(el);
  if (!own) springs.set(el, (own = {}));
  return own;
}

function channel(el: HTMLElement, name: Channel): Spring {
  return (channels(el)[name] ??= { p: REST[name], v: 0, t: REST[name], k: 300, c: 26 });
}

function paint(el: HTMLElement) {
  const own = channels(el);
  const at = (name: Channel) => own[name]?.p ?? REST[name];
  el.style.transform = `translate3d(${at('x')}px,${at('y')}px,0) rotate(${at('r')}deg) scale(${at('s')})`;
  if (own.o) el.style.opacity = String(Math.max(0, Math.min(1, own.o.p)));
}

export function set(el: HTMLElement, v: Values): void {
  for (const [name, value] of Object.entries(v) as [Channel, number][]) {
    const each = channel(el, name);
    each.p = each.t = value;
    each.v = 0;
  }
  paint(el);
}

export function spring(el: HTMLElement, v: Values, k = 300, c = 26): void {
  if (calm.matches) return set(el, v);
  for (const [name, value] of Object.entries(v) as [Channel, number][]) Object.assign(channel(el, name), { t: value, k, c });
  moving.add(el);
  run();
}

export function kick(el: HTMLElement, ch: Channel, velocity: number, k = 420, c = 14): void {
  if (calm.matches) return;
  const each = channel(el, ch);
  each.v += velocity;
  each.k = k;
  each.c = c;
  moving.add(el);
  run();
}

function stepSprings(dt: number) {
  const steps = Math.max(1, Math.ceil(dt / STEP));
  const h = dt / steps;
  for (const el of moving) {
    let busy = false;
    for (const [name, s] of Object.entries(channels(el))) {
      const close = name === 's' || name === 'o' ? 0.001 : 0.05;
      for (let i = 0; i < steps; i++) {
        s.v += (-s.k * (s.p - s.t) - s.c * s.v) * h;
        s.p += s.v * h;
      }
      if (Math.abs(s.p - s.t) < close && Math.abs(s.v) < close * 10) {
        s.p = s.t;
        s.v = 0;
      } else busy = true;
    }
    paint(el);
    if (!busy || !el.isConnected) moving.delete(el);
  }
}

function tick(time: number) {
  frame = 0;
  if (!drawing) return;
  const dt = Math.min(0.25, Math.max(0, time - last) / 1000);
  last = time;
  stepSprings(dt);
  for (const fn of listeners) fn(dt);
  run();
}

function run() {
  if (frame || !drawing || (moving.size === 0 && listeners.size === 0)) return;
  frame = requestAnimationFrame(tick);
}

/** Calls `fn` every frame with the seconds since the last one. The answer stops it. */
export function onFrame(fn: (dt: number) => void): () => void {
  listeners.add(fn);
  last = performance.now();
  run();
  return () => void listeners.delete(fn);
}

/** Stops all drawing while nobody can see the window, and starts it again. */
export function setDrawing(on: boolean): void {
  drawing = on;
  document.documentElement.dataset.drawing = String(on);
  last = performance.now();
  run();
}
