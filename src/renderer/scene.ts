// One landscape for the Today window and lessons: the train's movement, the light and the window frame.
import type { PackManifest } from '../shared/types.ts';
import { calm, kick, onFrame } from './motion.ts';
import { Fog, type FogLayer } from './scene/fog.ts';
import { drawLandscape, type Box, type View } from './scene/landscape.ts';
import { clamp, coloursAt, landOf, mix, mostOf, rnd, type Land, type Scenery } from './scene/palette.ts';
import { drawStation, type Placed, type Station } from './scene/stations.ts';
import { snd } from './sound.ts';

export type { Station } from './scene/stations.ts';
export type { FogLayer } from './scene/fog.ts';

const ARRIVAL_DISTANCE = 1700;
/** An arrival is over by now, even if nothing was drawn. */
const ARRIVAL_LIMIT_MS = 6000;
const CLACK_EVERY = 640;
const PAGE = '#edf2ee';

export class Scene {
  #canvas!: HTMLCanvasElement;
  /** The element whose place is the window. Without one, the window is the whole canvas. */
  #frame: HTMLElement | null = null;
  #theme: PackManifest['theme'] | undefined;
  #stop: () => void;
  #fog: Fog;

  #distance = 0;
  #speed = 0;
  #cruise = 0;
  #target: number | null = null;
  #arrived: (() => void) | undefined;
  #time = 0.36;
  #light = 0.36;
  #land: Land = landOf('paddies');
  #braking = 0;
  #bump = { p: 0, v: 0 };
  /** How far the window has grown from `#from`. */
  #grown = { p: 1, v: 0 };
  #from: Box | undefined;
  #stations: Placed[] = [];
  /** Where on the fogged window is written. */
  #pad: HTMLElement | null = null;
  #mist = 0;
  #mistGoal = 0;
  #wipe = 0;
  #wiping = false;
  #held = false;
  #clack = 0;
  #now = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.#canvas = canvas;
    this.#fog = new Fog(() => {
      const box = this.#canvas.getBoundingClientRect();
      return [box.left, box.top];
    });
    this.#stop = onFrame((dt) => {
      this.#now += dt;
      this.#move(dt);
      this.#draw(dt);
    });
  }

  /** Looks out through another canvas. The journey goes on. */
  show(canvas: HTMLCanvasElement, frame: HTMLElement | null = null): void {
    this.#canvas = canvas;
    this.#frame = frame;
    this.#from = undefined;
    this.#draw(0);
  }

  setTheme(t: PackManifest['theme']): void {
    if (!this.#theme) this.#land = landOf(t.scenery);
    this.#theme = t;
  }

  light(goal: number): void {
    this.#light = clamp(goal);
  }

  /** Runs at this speed, leaving behind any station not yet reached. */
  cruise(speed: number): void {
    this.#cruise = speed;
    if (speed > 0 && this.#target !== null) {
      this.#target = null;
      this.#arrived?.();
      this.#arrived = undefined;
    }
  }

  /** Stops the train while nobody is there. A station it is pulling in to, it still reaches. */
  hold(on: boolean): void {
    this.#held = on;
  }

  /** A fresh view at this time of day, already at this speed and with nothing left of a journey. */
  settle(light: number, speed: number): void {
    this.#time = this.#light = light;
    this.#speed = this.#cruise = speed;
    this.#target = null;
    this.#arrived?.();
    this.#arrived = undefined;
    this.#stations = [];
    this.#mist = this.#mistGoal = this.#wipe = 0;
    this.#wiping = false;
    this.#fog.clear();
  }

  /** The train standing at this station, where there is nothing left to guess about its reading. */
  stopAt(s: Station): void {
    this.#speed = this.#cruise = 0;
    this.#target = null;
    this.#stations = [{ ...s, x: this.#distance, shown: this.#now - 1 }];
  }

  arriveAt(s: Station): Promise<void> {
    this.#stations = this.#stations.filter((each) => each.x - this.#distance > -2600 && each.x - this.#distance < 900);
    const x = this.#distance + ARRIVAL_DISTANCE;
    this.#stations.push({ ...s, x });
    this.#target = x;
    this.#arrived?.();
    return new Promise((resolve) => {
      const limit = setTimeout(resolve, ARRIVAL_LIMIT_MS);
      this.#arrived = () => {
        clearTimeout(limit);
        resolve();
      };
      if (calm.matches) this.#halt();
    });
  }

  revealReading(): void {
    const latest = this.#stations.at(-1);
    if (latest) latest.shown ??= this.#now;
  }

  brake(): void {
    if (this.#speed > 200) this.#braking = 0.5;
  }

  jolt(power: number): void {
    if (calm.matches) return;
    this.#bump.v += power * 90;
    const car = document.getElementById('car');
    if (car) kick(car, 'r', power * 130, 260, 9);
    document.querySelectorAll<HTMLElement>('#sill .pick').forEach((ticket, i) => kick(ticket, 'x', power * (210 + rnd(i) * 120), 170, 13));
  }

  growFrom(r: DOMRect): void {
    if (calm.matches) return;
    const canvas = this.#canvas.getBoundingClientRect();
    this.#from = { x: r.left - canvas.left, y: r.top - canvas.top, w: r.width, h: r.height };
    this.#grown = { p: 0, v: 0 };
  }

  /** Mists the window over, to be written on where `pad` is, or wipes it clear. */
  fog(on: boolean, pad: HTMLElement | null = null): void {
    if (on) {
      this.#pad = pad;
      this.#mistGoal = 1;
      this.#wiping = false;
      this.#wipe = 0;
    } else if (this.#mist > 0.05) this.#wiping = true;
    else {
      this.#mist = this.#mistGoal = 0;
      this.#fog.clear();
    }
  }

  get fogLayer(): FogLayer {
    return this.#fog;
  }

  destroy(): void {
    this.#stop();
    this.#arrived?.();
  }

  #halt() {
    if (this.#target === null) return;
    this.#distance = this.#target;
    this.#target = null;
    this.#speed = this.#cruise = 0;
    this.jolt(0.35);
    this.#arrived?.();
    this.#arrived = undefined;
  }

  #move(dt: number) {
    const steps = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.#braking = Math.max(0, this.#braking - h);
      let want = calm.matches || this.#held ? 0 : this.#cruise;
      if (this.#target !== null) want = Math.min(1150, (this.#target - this.#distance) * 1.9);
      if (this.#braking) want *= 0.12;
      const pull = clamp((want - this.#speed) * (this.#target !== null ? 8 : 2.2), -2600, 1100);
      this.#speed += pull * h;
      this.#distance += this.#speed * h;
      if (this.#target !== null && this.#target - this.#distance < 0.7 && this.#speed < 6) this.#halt();
      this.#grown.v += (-60 * (this.#grown.p - 1) - 14 * this.#grown.v) * h;
      this.#grown.p += this.#grown.v * h;
      this.#bump.v += (-420 * this.#bump.p - 17 * this.#bump.v) * h;
      this.#bump.p += this.#bump.v * h;
    }
    const near = (from: number, to: number, rate: number) => (calm.matches ? to : from + (to - from) * (1 - Math.exp(-dt * rate)));
    this.#time = near(this.#time, this.#light, 1.3);
    this.#mist = near(this.#mist, this.#mistGoal, 3.2);
    if (this.#theme) {
      const goal = landOf(this.#theme.scenery);
      for (const each of Object.keys(goal) as Scenery[]) this.#land[each] = near(this.#land[each], goal[each], 5);
    }
    if (this.#wiping) {
      this.#wipe = calm.matches ? 1 : Math.min(1, this.#wipe + dt * 1.5);
      if (this.#wipe >= 1) {
        this.#wiping = false;
        this.#mist = this.#mistGoal = this.#wipe = 0;
        this.#fog.clear();
      }
    }
    this.#clack += this.#speed * dt;
    if (this.#clack > CLACK_EVERY) {
      this.#clack = 0;
      snd.clack(clamp(this.#speed / 900) * 0.6);
    }
  }

  /** Where the window is on the canvas. */
  #window(): Box {
    if (!this.#frame) return { x: 0, y: 0, w: this.#canvas.clientWidth, h: this.#canvas.clientHeight };
    return this.#boxOf(this.#frame);
  }

  #boxOf(frame: HTMLElement): Box {
    const canvas = this.#canvas.getBoundingClientRect();
    // The layout's own box: the springs that bring the window in must not move the view about.
    let x = 0;
    let y = 0;
    for (let el: HTMLElement | null = frame; el; el = el.offsetParent as HTMLElement | null) {
      x += el.offsetLeft;
      y += el.offsetTop;
    }
    return { x: x - canvas.left, y: y - canvas.top, w: frame.offsetWidth, h: frame.offsetHeight };
  }

  #draw(dt: number) {
    const canvas = this.#canvas;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    const g = canvas.getContext('2d');
    if (!g || !this.#theme || W < 1 || H < 1) return;
    const ratio = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(W * ratio) || canvas.height !== Math.round(H * ratio)) {
      canvas.width = Math.round(W * ratio);
      canvas.height = Math.round(H * ratio);
    }
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    const framed = this.#frame !== null;
    let R = this.#window();
    const from = this.#from;
    const grown = this.#grown.p;
    if (framed && from && Math.abs(1 - grown) > 0.001) {
      R = { x: mix(from.x, R.x, grown), y: mix(from.y, R.y, grown), w: mix(from.w, R.w, grown), h: mix(from.h, R.h, grown) };
    }
    const radius = this.#theme.radius;
    const view: View = {
      g, W, H, R, D: this.#distance + this.#bump.p, v: this.#speed, time: this.#time, land: this.#land, scenery: mostOf(this.#land),
      colours: coloursAt(this.#time, this.#land),
    };
    if (framed) {
      g.fillStyle = PAGE;
      g.fillRect(0, 0, W, H);
    }
    g.save();
    if (framed) {
      g.beginPath();
      g.roundRect(R.x, R.y, R.w, R.h, radius);
      g.clip();
    }
    drawLandscape(view);
    for (const station of this.#stations) drawStation(view, station, this.#theme.colour, this.#now, calm.matches);
    if (framed) {
      // The shine on the glass
      g.fillStyle = 'rgba(255,255,255,.055)';
      g.beginPath();
      g.moveTo(R.x + R.w * 0.12, R.y);
      g.lineTo(R.x + R.w * 0.3, R.y);
      g.lineTo(R.x + R.w * 0.12, R.y + R.h);
      g.lineTo(R.x - R.w * 0.06, R.y + R.h);
      g.fill();
    }
    if (this.#mist > 0.01) {
      const at = this.#pad?.isConnected ? this.#boxOf(this.#pad) : undefined;
      this.#fog.draw(g, R, { at, dt, opacity: this.#mist, wipe: this.#wipe, line: this.#theme.colour, now: this.#now, calm: calm.matches });
    }
    g.restore();
    if (!framed) return;
    for (const [out, width, colour] of [[0, 7, '#17201d'], [6, 5, '#fff'], [9.5, 2, '#9aaba2']] as const) {
      g.lineWidth = width;
      g.strokeStyle = colour;
      g.beginPath();
      g.roundRect(R.x - out, R.y - out, R.w + out * 2, R.h + out * 2, radius + out);
      g.stroke();
    }
  }
}
