// One landscape for the Today window and lessons: the train's movement, the light and the window frame.
import type { PackManifest } from '../shared/types.ts';
import { calm, kick, onFrame } from './motion.ts';
import { Fog, type FogLayer } from './scene/fog.ts';
import { drawLandscape, drawTunnel, type Box, type Tunnel, type View } from './scene/landscape.ts';
import { clamp, coloursAt, mix, rnd } from './scene/palette.ts';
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
  /** 0 is paddies, 1 olive hills. */
  #dry = 0;
  #braking = 0;
  #bump = { p: 0, v: 0 };
  /** How far the window has grown from `#from`. */
  #grown = { p: 1, v: 0 };
  #from: Box | undefined;
  #stations: Placed[] = [];
  #tunnel: Tunnel | null = null;
  #mist = 0;
  #mistGoal = 0;
  #wipe = 0;
  #wiping = false;
  #held = false;
  /** When the tunnel was told to end. */
  #tunnelShut: number | undefined;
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
    if (!this.#theme) this.#dry = t.scenery === 'olives' ? 1 : 0;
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

  /** Runs on for a screen that brings a sign of its own: none of the line's is to be seen behind it. */
  runOn(speed: number): void {
    this.cruise(speed);
    // A train that does not move for those who ask for less motion would stay beside the last one.
    if (calm.matches) this.#stations = [];
  }

  /** Stops the train while nobody is there. A station it is pulling in to, it still reaches. */
  hold(on: boolean): void {
    this.#held = on;
  }

  /** Comes to a stand this far on. */
  pullUp(distance: number): void {
    const left = this.#tunnel && this.#tunnel.to < 1e8 ? Math.max(0, this.#tunnel.to - this.#distance) : 0;
    if (this.#tunnel && this.#tunnel.to > 1e8) this.tunnel(false);
    this.#cruise = 0;
    this.#target = this.#distance + distance + left;
    if (calm.matches) this.#halt();
  }

  /** A fresh view at this time of day, already at this speed and with nothing left of a journey. */
  settle(light: number, speed: number): void {
    this.#time = this.#light = light;
    this.#speed = this.#cruise = speed;
    this.#target = null;
    this.#arrived?.();
    this.#arrived = undefined;
    this.#stations = [];
    this.#tunnel = null;
    this.#mist = this.#mistGoal = this.#wipe = 0;
    this.#wiping = false;
    this.#fog.clear();
  }

  /** The train standing at this station, where there is nothing left to guess about its reading. */
  stopAt(s: Station): void {
    this.#speed = this.#cruise = 0;
    this.#target = null;
    this.#tunnel = null;
    this.#stations = [{ ...s, x: this.#distance, shown: this.#now - 1 }];
  }

  /** Whether the tunnel is behind the window from this far inside its left edge. */
  darkFrom(left: number): boolean {
    const tunnel = this.#tunnel;
    return !!tunnel && this.#distance >= tunnel.from + this.#window().w / 2 - left && this.#distance < tunnel.to;
  }

  arriveAt(s: Station): Promise<void> {
    let distance = ARRIVAL_DISTANCE;
    // Any tunnel must be behind the train by the time it stops.
    if (this.#tunnel) {
      this.tunnel(false);
      if (this.#tunnel) distance += Math.max(0, this.#tunnel.to - this.#distance);
    }
    this.#stations = this.#stations.filter((each) => each.x - this.#distance > -2600 && each.x - this.#distance < 900);
    const x = this.#distance + distance;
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

  tunnel(on: boolean): void {
    const open = this.#tunnel && this.#tunnel.to > 1e8 ? this.#tunnel : null;
    const width = this.#window().w;
    if (on) {
      // Ended by the lesson before and wanted again at once: it never ended.
      if (this.#tunnel && this.#tunnelShut === this.#now) this.#tunnel.to = 1e9;
      // A train that does not move for those who ask for less motion is in the tunnel at once.
      else if (!open) this.#tunnel = { from: this.#distance + (calm.matches ? -width : width * 0.62 + 80), to: 1e9 };
    } else if (this.#speed < 1 && this.#cruise < 1 && this.#target === null) {
      // A standing train would never leave it.
      this.#tunnel = null;
    } else if (open) {
      open.to = this.#distance + width * 0.55;
      this.#tunnelShut = this.#now;
    }
  }

  brake(): void {
    if (this.#speed > 200) this.#braking = 0.5;
  }

  jolt(power: number): void {
    if (calm.matches) return;
    this.#bump.v += power * 90;
    const mark = document.getElementById('mark');
    if (mark) kick(mark, 'r', power * 130, 260, 9);
    document.querySelectorAll<HTMLElement>('#sill .tk').forEach((ticket, i) => kick(ticket, 'x', power * (210 + rnd(i) * 120), 170, 13));
    for (const board of document.querySelectorAll<HTMLElement>('.flapboard')) kick(board, 'r', power * 26, 170, 13);
  }

  growFrom(r: DOMRect): void {
    if (calm.matches) return;
    const canvas = this.#canvas.getBoundingClientRect();
    this.#from = { x: r.left - canvas.left, y: r.top - canvas.top, w: r.width, h: r.height };
    this.#grown = { p: 0, v: 0 };
  }

  fog(on: boolean): void {
    if (on) {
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
    this.#dry = near(this.#dry, this.#theme?.scenery === 'olives' ? 1 : 0, 5);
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
    const canvas = this.#canvas.getBoundingClientRect();
    const frame = this.#frame;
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
      g, W, H, R, D: this.#distance + this.#bump.p, v: this.#speed, time: this.#time, dry: this.#dry,
      colours: coloursAt(this.#time, this.#dry),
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
    if (this.#tunnel && drawTunnel(view, this.#tunnel)) this.#tunnel = null;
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
      this.#fog.draw(g, R, { dt, opacity: this.#mist, wipe: this.#wipe, line: this.#theme.colour, now: this.#now, calm: calm.matches });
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
