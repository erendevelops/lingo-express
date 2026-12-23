// A finger on the fogged window. Strokes are in the 109 by 109 box of the stroke data, so how closely
// they must be followed does not depend on the size of the window or the screen.
import { announce, button, courseText } from '../dom.ts';
import { calm, onFrame, spring } from '../motion.ts';
import { snd } from '../sound.ts';
import type { Lesson } from './lesson.ts';
import { deal, phrase } from './parts.ts';

type Point = [number, number];
/** How many points each stroke is compared at. */
const POINTS = 30;
const CRUISE = 620;
const DEMO_AFTER_MS = 900;
const AGAIN_AFTER_MS = 1000;
const VERDICT_AFTER_MS = 350;

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lengthOf = (points: Point[]) => points.reduce((sum, each, i) => (i ? sum + distance(each, points[i - 1]!) : 0), 0);
/** How far apart two strokes are, point for point. */
const apart = (a: Point[], b: Point[]) => a.reduce((sum, each, i) => sum + distance(each, b[i]!), 0) / a.length;
const mix = (a: number, b: number, f: number) => a + (b - a) * f;

function ideal(d: string): Point[] {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  const length = path.getTotalLength();
  return Array.from({ length: POINTS }, (_, i) => {
    const { x, y } = path.getPointAtLength((length * i) / (POINTS - 1));
    return [x, y];
  });
}

/** The same line as points spread evenly along it. */
function even(points: Point[]): Point[] {
  const length = lengthOf(points);
  const out = [points[0]!];
  let walked = 0;
  let next = 1;
  let last = points[0]!;
  for (let i = 1; i < POINTS - 1; i++) {
    const want = (length * i) / (POINTS - 1);
    while (next < points.length && walked + distance(last, points[next]!) < want) {
      walked += distance(last, points[next]!);
      last = points[next++]!;
    }
    const to = points[Math.min(next, points.length - 1)]!;
    const f = next < points.length ? (want - walked) / (distance(last, to) || 1) : 1;
    out.push([mix(last[0], to[0], f), mix(last[1], to[1], f)]);
  }
  out.push(points.at(-1)!);
  return out;
}

export const trace: Lesson = (step, pack, ui, answer) => {
  const item = pack.items[step.item]!;
  const strokes = pack.strokes[item.text]!.map(ideal);
  const glass = ui.scene.fogLayer;
  ui.scene.cruise(CRUISE);
  glass.clear();
  ui.scene.fog(true);
  glass.ideal = strokes;

  const pad = document.createElement('div');
  pad.id = 'pad';
  pad.setAttribute('role', 'img');
  pad.setAttribute('aria-label', `Fogged window for tracing ${item.reading}, ${strokes.length} ${strokes.length === 1 ? 'stroke' : 'strokes'}`);
  ui.win.append(pad);
  ui.say(phrase('Write ', courseText('span', item.text, pack.manifest.lang), ' on the fogged window.'), `It sounds like “${item.reading}”. Watch how it’s written first.`);
  const line = () => document.querySelector('#msg p')!;
  const hint = (text: string) => void (line().textContent = text);

  let n = 0;
  let busy = true;
  let over = false;
  let misses = 0;
  let pointer: number | undefined;
  let demo: { stroke: number; part: number; wait: number } | undefined;
  /** A stroke that was good enough dries into its ideal shape. */
  let drying: { from: Point[]; to: Point[]; time: number } | undefined;

  const ask = () => {
    busy = false;
    glass.dot = strokes[n]![0]!;
    hint(`Stroke ${n + 1} of ${strokes.length}. Start at the dot and drag.`);
  };
  /** How many times the writing has been shown, so that a showing asked for meanwhile is not started again. */
  let shown = 0;
  const watch = () => {
    if (over || n >= strokes.length) return;
    shown++;
    busy = true;
    pointer = undefined;
    glass.dot = glass.live = null;
    hint('Watch how it’s written.');
    demo = { stroke: n, part: 0, wait: 0.15 };
  };

  function watchIn(ms: number) {
    const before = shown;
    ui.later(() => {
      if (shown === before) watch();
    }, ms);
  }

  const again = button('Show Me Again', { onclick: () => void (!demo && !drying && watch()) });
  const skip = button('Skip Tracing', {
    onclick: () => {
      if (over) return;
      finish();
      glass.done = [...strokes];
      hint('Skipped. Nothing is marked against you.');
      announce('Skipped. Nothing is marked against you.');
      void answer('');
    },
  });
  skip.classList.add('quiet');
  function finish() {
    over = busy = true;
    demo = drying = pointer = undefined;
    glass.demo = glass.dot = glass.live = null;
    for (const each of [again, skip]) each.setAttribute('aria-disabled', 'true');
  }

  function miss(raw: Point[], fair: Point[] | undefined, short: boolean) {
    glass.fade(raw);
    glass.live = null;
    snd.bad();
    ui.scene.brake();
    ui.scene.jolt(1);
    misses++;
    glass.dot = strokes[n]![0]!;
    const backwards = fair && apart([...fair].reverse(), strokes[n]!) < 11;
    const text = backwards
      ? 'Right shape, other direction. Start at the dot.'
      : short
        ? 'A little longer. Keep dragging to the end of the stroke.'
        : 'Not quite. Follow the faint stroke from the dot.';
    hint(text);
    announce(text);
    if (misses < 2) return;
    misses = 0;
    busy = true;
    watchIn(AGAIN_AFTER_MS);
  }

  function lift() {
    const raw = glass.live;
    pointer = undefined;
    if (!raw || busy) return;
    const goal = strokes[n]!;
    const ratio = lengthOf(raw) / lengthOf(goal);
    const fair = raw.length > 2 ? even(raw) : undefined;
    const good = fair && ratio > 0.55 && ratio < 1.6 && apart(fair, goal) < 10 && distance(fair[0]!, goal[0]!) < 20;
    if (!good) return miss(raw, fair, !fair || ratio <= 0.55);
    busy = true;
    misses = 0;
    snd.rub(n);
    drying = { from: fair, to: goal, time: 0 };
    glass.live = fair;
  }

  const cancel = () => {
    pointer = undefined;
    if (!glass.live || busy) return;
    glass.fade(glass.live);
    glass.live = null;
    ask();
  };

  pad.onpointerdown = (event) => {
    // One finger writes; any other is left alone until it is lifted.
    if (busy || pointer !== undefined || event.button !== 0) return;
    event.preventDefault();
    pointer = event.pointerId;
    // Refused when the pointer is already gone. The glass works without it.
    try {
      pad.setPointerCapture(event.pointerId);
    } catch (error) {
      console.warn(error);
    }
    glass.live = [glass.toStroke(event.clientX, event.clientY)];
    glass.dot = null;
  };
  pad.onpointermove = (event) => {
    if (event.pointerId !== pointer || !glass.live || busy) return;
    const box = pad.getBoundingClientRect();
    const all = event.getCoalescedEvents?.() ?? [];
    for (const each of all.length ? all : [event]) {
      // A stroke that leaves the glass ends there.
      if (each.clientX < box.left || each.clientX > box.right || each.clientY < box.top || each.clientY > box.bottom) return lift();
      const point = glass.toStroke(each.clientX, each.clientY);
      if (distance(point, glass.live!.at(-1)!) > 0.5) glass.live!.push(point);
    }
  };
  pad.onpointerup = (event) => {
    if (event.pointerId === pointer) lift();
  };
  pad.onpointercancel = pad.onlostpointercapture = (event) => {
    if (event.pointerId === pointer) cancel();
  };

  function written() {
    finish();
    for (const each of [again, skip]) spring(each, { o: 0, y: 20 }, 200, 22);
    void answer('written').then(() => ui.later(() => {
      const count = `${strokes.length} ${strokes.length === 1 ? 'stroke' : 'strokes'}, in the right order.`;
      const title = phrase('That’s ', courseText('span', item.text, pack.manifest.lang), `, “${item.reading}”.`);
      void ui.verdict(true, title, item.note ?? count);
    }, VERDICT_AFTER_MS));
  }

  const stop = onFrame((dt) => {
    if (demo) {
      if (demo.wait > 0) demo.wait -= dt;
      else {
        const stroke = strokes[demo.stroke]!;
        // A long stroke is drawn more slowly than a short one.
        const speed = Math.max(1.2, Math.min(2.2, 90 / lengthOf(stroke)));
        demo.part += dt * speed * (calm.matches ? 9 : 1);
        glass.demo = { stroke: demo.stroke, part: Math.min(1, demo.part) };
        if (demo.part >= 1.12) {
          glass.fade(stroke);
          glass.demo = null;
          if (demo.stroke < strokes.length - 1) demo = { stroke: demo.stroke + 1, part: 0, wait: 0.12 };
          else {
            demo = undefined;
            ask();
          }
        }
      }
    }
    if (drying) {
      drying.time += dt;
      const t = drying.time;
      const dry = calm.matches || t > 0.55;
      const f = dry ? 1 : 1 - Math.exp(-10 * t) * Math.cos(15 * t);
      const { from, to } = drying;
      glass.live = from.map(([x, y], i) => [mix(x, to[i]![0], f), mix(y, to[i]![1], f)]);
      if (!dry) return;
      glass.done = [...glass.done, to];
      glass.live = null;
      drying = undefined;
      n++;
      if (n < strokes.length) ask();
      else written();
    }
  });

  deal(ui, again, skip);
  again.focus({ preventScroll: true });
  watchIn(calm.matches ? 100 : DEMO_AFTER_MS);

  return {
    destroy() {
      stop();
      pad.onpointerdown = pad.onpointermove = pad.onpointerup = pad.onpointercancel = pad.onlostpointercapture = null;
      pad.remove();
      glass.demo = glass.dot = glass.live = null;
      ui.scene.fog(false);
    },
  };
};
