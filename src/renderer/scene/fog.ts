// The fogged window that a finger writes on. Strokes are in the 109 by 109 box of the stroke data.
import type { Box } from './landscape.ts';
import { clamp, ease, rnd } from './palette.ts';

type Point = [number, number];
export interface FogLayer {
  ideal: Point[][];
  done: Point[][];
  live: Point[] | null;
  demo: { stroke: number; part: number } | null;
  dot: Point | null;
  fade(p: Point[]): void;
  /** Wipes away everything written. */
  clear(): void;
  toStroke(clientX: number, clientY: number): Point;
}

const STROKE_BOX = 109;
interface Drip { x: number; y: number; length: number; most: number }

function trail(c: CanvasRenderingContext2D, points: Point[], width: number) {
  if (points.length < 2) return;
  c.beginPath();
  c.moveTo(...points[0]!);
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i]!;
    const [nx, ny] = points[i + 1]!;
    c.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  c.lineTo(...points.at(-1)!);
  c.lineWidth = width;
  c.stroke();
}

export class Fog implements FogLayer {
  ideal: Point[][] = [];
  done: Point[][] = [];
  live: Point[] | null = null;
  demo: { stroke: number; part: number } | null = null;
  dot: Point | null = null;

  #fading: { points: Point[]; alpha: number }[] = [];
  #drips: Drip[] = [];
  #dripped = 0;
  #glass: HTMLCanvasElement | undefined;
  #wet = document.createElement('canvas');
  /** Where the stroke box lies on the scene's canvas. */
  #at = { scale: 1, x: 0, y: 0 };
  #origin: () => Point;

  constructor(origin: () => Point) {
    this.#origin = origin;
  }

  fade(points: Point[]): void {
    this.#fading.push({ points, alpha: 1 });
  }

  toStroke(clientX: number, clientY: number): Point {
    const [left, top] = this.#origin();
    return [(clientX - left - this.#at.x) / this.#at.scale, (clientY - top - this.#at.y) / this.#at.scale];
  }

  clear(): void {
    this.ideal = [];
    this.done = [];
    this.live = this.demo = this.dot = null;
    this.#fading = [];
    this.#drips = [];
    this.#dripped = 0;
  }

  place(R: Box): void {
    const size = Math.min(R.h * 0.92, R.w * 0.8);
    this.#at = { scale: size / STROKE_BOX, x: R.x + (R.w - size) / 2, y: R.y + (R.h - size) / 2 };
  }

  /** The misted pane with its droplets, painted once for each size. */
  #pane(w: number, h: number, ratio: number): HTMLCanvasElement {
    if (this.#glass?.width === w && this.#glass.height === h) return this.#glass;
    const glass = document.createElement('canvas');
    glass.width = this.#wet.width = w;
    glass.height = this.#wet.height = h;
    const c = glass.getContext('2d')!;
    const gradient = c.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, 'rgba(222,231,234,.9)');
    gradient.addColorStop(1, 'rgba(205,218,223,.96)');
    c.fillStyle = gradient;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      c.fillStyle = i % 2 ? 'rgba(255,255,255,.34)' : 'rgba(120,142,156,.2)';
      c.beginPath();
      c.arc(rnd(i) * w, rnd(i + 3000) * h, (0.5 + rnd(i + 6000) * 1.7) * ratio, 0, 7);
      c.fill();
    }
    return (this.#glass = glass);
  }

  draw(g: CanvasRenderingContext2D, R: Box, o: { at?: Box; dt: number; opacity: number; wipe: number; line: string; now: number; calm: boolean }): void {
    // Once it is written the place stays, while the window is wiped.
    if (o.at) this.place(o.at);
    const ratio = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(1, Math.round(R.w * ratio));
    const h = Math.max(1, Math.round(R.h * ratio));
    const pane = this.#pane(w, h, ratio);
    const f = this.#wet.getContext('2d')!;
    const { scale, x, y } = this.#at;
    f.setTransform(1, 0, 0, 1, 0, 0);
    f.globalCompositeOperation = 'source-over';
    f.globalAlpha = 1;
    f.clearRect(0, 0, w, h);
    f.drawImage(pane, 0, 0);
    f.globalCompositeOperation = 'destination-out';
    f.lineCap = f.lineJoin = 'round';
    f.setTransform(scale * ratio, 0, 0, scale * ratio, (x - R.x) * ratio, (y - R.y) * ratio);
    const cut = (points: Point[], alpha: number, width = 7) => {
      f.globalAlpha = alpha * 0.45;
      trail(f, points, width * 1.35);
      f.globalAlpha = alpha;
      trail(f, points, width);
    };
    this.ideal.forEach((points, i) => {
      if (i >= this.done.length) cut(points, 0.27);
    });
    for (const points of this.done) cut(points, 1);
    if (this.live) cut(this.live, 1);
    this.#fading = this.#fading.filter((each) => (each.alpha -= o.dt * 2.4) > 0);
    for (const each of this.#fading) cut(each.points, each.alpha);
    if (this.demo) {
      const stroke = this.ideal[this.demo.stroke]!;
      cut(stroke.slice(0, Math.max(2, Math.ceil(this.demo.part * stroke.length))), 0.8);
    }
    this.#drip(f, o.dt, o.calm);
    if (o.wipe) {
      f.globalAlpha = 1;
      const radius = ease(o.wipe) * 190;
      const gradient = f.createRadialGradient(54, 54, radius * 0.55, 54, 54, radius + 0.01);
      gradient.addColorStop(0, '#000');
      gradient.addColorStop(1, 'transparent');
      f.fillStyle = gradient;
      f.fillRect(-300, -100, 700, 400);
    }
    g.globalAlpha = clamp(o.opacity);
    g.drawImage(this.#wet, R.x, R.y, R.w, R.h);
    g.globalAlpha = 1;
    if (o.opacity > 0.6) this.#tip(g, o);
  }

  /** Water runs down from the end of each finished stroke. */
  #drip(f: CanvasRenderingContext2D, dt: number, calm: boolean) {
    for (; this.#dripped < this.done.length; this.#dripped++) {
      const end = this.done[this.#dripped]!.at(-1);
      if (end) this.#drips.push({ x: end[0], y: end[1] + 2, length: 0, most: 9 + rnd(this.#dripped + 2) * 13 });
      // The first stroke also sends a drop down the middle of the pane.
      if (this.#dripped === 0) this.#drips.push({ x: 60, y: 60, length: 0, most: 24 });
    }
    for (const drip of this.#drips) {
      drip.length = calm ? drip.most : Math.min(drip.most, drip.length + dt * (8 + drip.length * 0.8));
      f.globalAlpha = 0.85;
      const points: Point[] = [];
      for (let y = 0; y <= drip.length; y += 2) points.push([drip.x + Math.sin(y * 0.35 + drip.x) * 0.5, drip.y + y]);
      trail(f, points, 1.5);
      if (!points.length) continue;
      f.beginPath();
      f.arc(...points.at(-1)!, 1.25, 0, 7);
      f.fill();
    }
  }

  /** The dot where the next stroke starts, or the finger that shows how it goes. */
  #tip(g: CanvasRenderingContext2D, o: { line: string; now: number; calm: boolean }) {
    const stroke = this.demo ? this.ideal[this.demo.stroke]! : undefined;
    const tip = stroke ? stroke[Math.min(stroke.length - 1, Math.ceil(this.demo!.part * stroke.length))] : this.dot;
    if (!tip) return;
    const x = this.#at.x + tip[0] * this.#at.scale;
    const y = this.#at.y + tip[1] * this.#at.scale;
    if (!this.demo) {
      const pulse = o.calm ? 0.4 : (o.now * 0.8) % 1;
      g.strokeStyle = `rgba(13,26,22,${1 - pulse})`;
      g.lineWidth = 3;
      g.beginPath();
      g.arc(x, y, 13 + pulse * 20, 0, 7);
      g.stroke();
    }
    g.fillStyle = o.line;
    g.strokeStyle = '#0d1a16';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(x, y, 12, 0, 7);
    g.fill();
    g.stroke();
  }
}
