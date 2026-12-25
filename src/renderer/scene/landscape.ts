// The view out of the window: sky, ranges, fields, houses, poles and the tunnel.
import { clamp, css, ease, mix, rnd, type Colours, type Land, type Scenery } from './palette.ts';

export interface Box { x: number; y: number; w: number; h: number }
export interface View {
  g: CanvasRenderingContext2D;
  /** The canvas, and the window on it. */
  W: number;
  H: number;
  R: Box;
  /** Distance travelled and speed. */
  D: number;
  v: number;
  /** 0 is first light, 1 full day. */
  time: number;
  land: Land;
  /** The view that there is most of. */
  scenery: Scenery;
  colours: Colours;
}

function sky({ g, W, H, R, D, time, colours: C }: View, horizon: number) {
  const h = R.h;
  const gradient = g.createLinearGradient(0, R.y, 0, horizon);
  gradient.addColorStop(0, css(C.top));
  gradient.addColorStop(0.62, css(C.mid));
  gradient.addColorStop(1, css(C.hor));
  g.fillStyle = gradient;
  g.fillRect(0, R.y - 30, W, H - R.y + 30);
  if (time < 0.4) {
    g.fillStyle = `rgba(255,255,255,${0.75 * (1 - time / 0.4)})`;
    for (let i = 0; i < 70; i++) {
      const size = 1 + rnd(i + 9) * 1.6;
      g.fillRect(rnd(i) * W, R.y + rnd(i + 200) * h * 0.4, size, size);
    }
  }
  if (time > 0.42) {
    const up = ease((time - 0.42) / 0.26);
    const hot = clamp((time - 0.76) / 0.2);
    g.fillStyle = css([mix(226, 255, hot), mix(54, 246, hot), mix(40, 214, hot)]);
    g.beginPath();
    g.arc(R.x + R.w / 2 + R.w * 0.27, horizon + h * 0.16 - up * h * 0.42, h * 0.15, 0, 7);
    g.fill();
  }
  // Clouds
  g.fillStyle = css(C.hor, 0.5);
  for (let i = 0; i < 9; i++) {
    const span = 2200;
    const x = (((rnd(i + 40) * span - D * 0.018) % span) + span) % span - 300;
    const y = R.y + h * (0.1 + rnd(i + 70) * 0.33);
    const w = 160 + rnd(i) * 260;
    g.beginPath();
    g.roundRect(x, y, w, h * 0.032, h * 0.016);
    g.roundRect(x + w * 0.3, y + h * 0.032, w * 0.8, h * 0.026, h * 0.013);
    g.fill();
  }
}

/** The far range, with a volcano above the paddies. */
function farRange({ g, W, H, R, D, time, land, colours: C }: View, horizon: number) {
  const h = R.h;
  const cx = R.x + R.w / 2;
  const far = D * 0.035;
  const peak = (x: number) => {
    const span = 2400;
    const dx = (((x + far - cx + R.w * 0.22) % span) + span * 1.5) % span - span / 2;
    return Math.min(Math.exp(-Math.abs(dx) / (h * 0.4)) * h * 0.52, h * 0.465 + Math.sin(dx * 0.11) * h * 0.006) * land.paddies;
  };
  const range = (x: number) => 14 + Math.sin((x + far) * 0.006) * 10 + Math.sin((x + far) * 0.017 + 2) * 6 + h * 0.05;
  g.fillStyle = css(C.far);
  g.beginPath();
  g.moveTo(0, H);
  for (let x = 0; x <= W + 6; x += 6) g.lineTo(x, horizon - Math.max(range(x), peak(x)));
  g.lineTo(W, H);
  g.fill();
  if (land.paddies <= 0.4) return;
  // Snow
  g.fillStyle = `rgba(255,255,255,${mix(0.35, 0.92, time) * land.paddies})`;
  g.beginPath();
  let on = false;
  const cut = h * 0.3;
  for (let x = 0; x <= W; x += 3) {
    const p = peak(x);
    if (p > cut) {
      if (on) g.lineTo(x, horizon - p);
      else g.moveTo(x, horizon - cut);
      on = true;
    } else on = false;
  }
  for (let x = W - (W % 3); x >= 0; x -= 3) {
    const p = peak(x);
    const edge = cut + Math.abs((((x + far) / 17) % 2) - 1) * h * 0.035 + (Math.sin((x + far) * 0.07) + Math.sin((x + far) * 0.031)) * h * 0.018 + h * 0.03;
    if (p > cut) g.lineTo(x, horizon - Math.min(p, edge));
  }
  g.fill();
}

function hills({ g, W, H, R, D, scenery, colours: C }: View, horizon: number) {
  const h = R.h;
  const at = D * 0.11;
  const hill = (x: number) => h * 0.035 + (Math.sin((x + at) * 0.0042) + 1) * h * 0.045 + Math.sin((x + at) * 0.013) * 4;
  g.fillStyle = css(C.hill);
  g.beginPath();
  g.moveTo(0, H);
  for (let x = 0; x <= W + 8; x += 8) g.lineTo(x, horizon - hill(x));
  g.lineTo(W, H);
  g.fill();
  g.fillStyle = css(C.tree);
  for (let i = Math.floor(at / 26) - 1; i * 26 - at < W + 30; i++) {
    if (rnd(i) < 0.42) continue;
    const x = i * 26 - at + rnd(i + 5) * 14;
    const base = horizon - hill(x) + 5;
    const t = h * (0.05 + rnd(i + 3) * 0.06);
    g.beginPath();
    if (scenery === 'meadows') {
      // Oaks, broad and round
      g.arc(x, base - t * 0.45, t * 0.42, 0, 7);
      g.arc(x + t * 0.36, base - t * 0.28, t * 0.3, 0, 7);
    } else if (scenery === 'paddies') {
      // Cedars
      g.moveTo(x - t * 0.3, base);
      g.lineTo(x, base - t);
      g.lineTo(x + t * 0.3, base);
    } else if (rnd(i + 8) > 0.5) g.ellipse(x, base - t * 0.7, t * 0.13, t * 0.8, 0, 0, 7);
    else g.arc(x, base - t * 0.25, t * 0.3, 0, 7);
    g.fill();
  }
}

/** Flooded fields that mirror the sky. */
function paddies({ g, W, R, D, v, colours: C }: View, base: number) {
  const h = R.h;
  let y = base + h * 0.015;
  for (let row = 0; row < 6; row++) {
    const height = h * (0.018 + row * 0.016);
    const cell = 190 + row * 90;
    const off = D * (0.2 + row * 0.12);
    const gap = 8 + row * 5;
    for (let i = Math.floor(off / cell) - 1; i * cell - off < W; i++) {
      const x = i * cell - off;
      if (rnd(i * 7 + row * 31) < 0.18) continue;
      g.fillStyle = css(C.water, 0.92);
      g.fillRect(x, y, cell - gap, height);
      g.fillStyle = css(C.field);
      if (v < 700) for (let k = 0; k < cell - gap; k += 16 + row * 4) g.fillRect(x + k + 6, y + height * 0.35, 2 + row * 0.5, height * 0.3);
    }
    y += height + h * (0.008 + row * 0.004);
  }
}

function olives({ g, W, R, D, colours: C }: View, base: number) {
  const h = R.h;
  for (let row = 0; row < 5; row++) {
    const y = base + h * [0.05, 0.1, 0.17, 0.26, 0.38][row]!;
    const size = h * [0.011, 0.017, 0.025, 0.036, 0.052][row]!;
    const cell = size * 5.2;
    const off = D * (0.2 + row * 0.13) + row * 37;
    g.fillStyle = css(C.water, 0.75);
    g.fillRect(0, y + size * 0.55, W, size * 0.7);
    for (let i = Math.floor(off / cell) - 1; i * cell - off < W + cell; i++) {
      const x = i * cell - off + (rnd(i + row * 50) - 0.5) * size;
      g.fillStyle = css(C.near);
      g.fillRect(x - size * 0.14, y - size * 0.2, size * 0.28, size * 1.1);
      g.fillStyle = css(C.tree);
      g.beginPath();
      g.ellipse(x, y - size * 0.6, size * (1.25 + rnd(i + row * 9) * 0.3), size, 0, 0, 7);
      g.fill();
    }
  }
}

/** Fields that rise and fall, with hedges between them, sheep and rape in flower. */
function meadows({ g, W, H, R, D, colours: C }: View, base: number) {
  const h = R.h;
  for (let row = 0; row < 5; row++) {
    const off = D * (0.19 + row * 0.13) + row * 210;
    const y = base + h * [0.02, 0.075, 0.15, 0.245, 0.36][row]!;
    const lift = h * (0.012 + row * 0.006);
    const top = (x: number) => y + Math.sin((x + off) * (0.0052 - row * 0.0007) + row * 1.9) * lift;
    const cell = 330 + row * 130;
    // The fields of this rise, some of them in flower
    for (let i = Math.floor(off / cell) - 1; i * cell - off < W; i++) {
      const from = Math.max(0, i * cell - off);
      const to = Math.min(W, (i + 1) * cell - off + 1);
      if (to <= from) continue;
      const kind = rnd(i * 5 + row * 17);
      g.fillStyle = kind < 0.24 ? css(C.water) : css(C.field);
      g.beginPath();
      g.moveTo(from, H);
      for (let x = from; x < to; x += 8) g.lineTo(x, top(x));
      g.lineTo(to, top(to));
      g.lineTo(to, H);
      g.fill();
      if (kind >= 0.24) {
        g.fillStyle = css(C.hill, 0.1 + kind * 0.4);
        g.fill();
      }
      if (kind < 0.55 || row === 0) continue;
      // Sheep
      const size = h * (0.004 + row * 0.0034);
      for (let k = 0; k < 5; k++) {
        const x = i * cell - off + cell * (0.15 + rnd(i * 11 + k + row) * 0.7);
        const foot = top(x) + h * (0.02 + rnd(i * 3 + k) * 0.03) + size;
        g.fillStyle = css(C.near);
        g.fillRect(x - size * 0.7, foot, size * 0.3, size * 0.8);
        g.fillRect(x + size * 0.5, foot, size * 0.3, size * 0.8);
        g.beginPath();
        g.ellipse(x + size * 1.35, foot - size * 0.55, size * 0.45, size * 0.34, 0.4, 0, 7);
        g.fill();
        g.fillStyle = css(C.hor);
        g.beginPath();
        g.ellipse(x, foot - size * 0.35, size * 1.2, size * 0.75, 0, 0, 7);
        g.fill();
      }
    }
    // The hedge along the top of it, with a tree here and there
    const size = h * (0.008 + row * 0.0045);
    const step = size * 1.5;
    g.fillStyle = css(C.tree);
    g.beginPath();
    for (let i = Math.floor(off / step) - 1; i * step - off < W + step; i++) {
      const x = i * step - off;
      const grown = rnd(i * 3 + row * 101);
      if (grown < 0.06) continue;
      const r = size * (grown > 0.96 ? 2.6 : 0.8 + rnd(i + row * 7) * 0.45);
      const up = grown > 0.96 ? r * 1.1 : 0;
      g.moveTo(x + r, top(x) - up);
      g.arc(x, top(x) - up, r, 0, 7);
      if (up) g.rect(x - r * 0.12, top(x) - up, r * 0.24, up + size);
    }
    g.fill();
  }
}

function houses({ g, W, R, D, time, scenery, colours: C }: View, base: number) {
  const h = R.h;
  const off = D * 0.24;
  for (let i = Math.floor(off / 330) - 1; i * 330 - off < W + 120; i++) {
    if (rnd(i + 60) < 0.3) continue;
    const x = i * 330 - off + rnd(i + 61) * 160;
    const w = h * (0.13 + rnd(i + 62) * 0.09);
    const height = w * 0.34;
    const b = base + h * 0.035;
    const brick = scenery === 'meadows';
    const wall = brick ? css([mix(64, 186, time), mix(42, 98, time), mix(66, 74, time)]) : css([mix(70, 250, time), mix(70, 244, time), mix(110, 230, time)]);
    g.fillStyle = scenery === 'paddies' ? css(C.tree) : wall;
    g.fillRect(x, b - height, w, height);
    if (brick) {
      // Chimneys
      g.fillRect(x + w * 0.1, b - height * 2.05, w * 0.1, height);
      g.fillRect(x + w * 0.8, b - height * 2.05, w * 0.1, height);
    }
    const tiles = brick ? css([mix(34, 92, time), mix(38, 98, time), mix(62, 110, time)]) : css([mix(50, 190, time), mix(40, 92, time), mix(70, 58, time)]);
    g.fillStyle = scenery === 'paddies' ? css(C.near) : tiles;
    g.beginPath();
    g.moveTo(x - w * 0.13, b - height);
    if (brick) {
      // A slate one, from gable to gable
      g.moveTo(x - w * 0.04, b - height);
      g.lineTo(x + w * 0.08, b - height * 1.75);
      g.lineTo(x + w * 0.92, b - height * 1.75);
      g.lineTo(x + w * 1.04, b - height);
    } else if (scenery === 'olives') {
      // A tiled roof
      g.moveTo(x - w * 0.05, b - height);
      g.lineTo(x + w * 0.5, b - height * 1.6);
      g.lineTo(x + w * 1.05, b - height);
    } else {
      // A curved one
      g.quadraticCurveTo(x + w * 0.14, b - height * 1.25, x + w * 0.24, b - height * 1.95);
      g.lineTo(x + w * 0.76, b - height * 1.95);
      g.quadraticCurveTo(x + w * 0.86, b - height * 1.25, x + w * 1.13, b - height);
    }
    g.fill();
    if (time < 0.55) {
      g.fillStyle = `rgba(255,208,112,${1 - time / 0.55})`;
      g.fillRect(x + w * 0.2, b - height * 0.7, w * 0.16, height * 0.4);
      if (rnd(i) > 0.5) g.fillRect(x + w * 0.6, b - height * 0.7, w * 0.16, height * 0.4);
    }
  }
}

export function drawLandscape(view: View): void {
  const { g, W, H, R, D, scenery, colours: C } = view;
  const horizon = R.y + R.h * 0.56;
  sky(view, horizon);
  farRange(view, horizon);
  hills(view, horizon);
  const base = horizon + R.h * 0.02;
  g.fillStyle = css(C.field);
  g.fillRect(0, base, W, H - base);
  if (scenery === 'meadows') {
    houses(view, base);
    meadows(view, base);
  } else {
    (scenery === 'olives' ? olives : paddies)(view, base);
    houses(view, base);
  }

  // Poles and wires
  const span = 860;
  const cx = R.x + R.w / 2;
  g.fillStyle = g.strokeStyle = css(C.near);
  g.lineWidth = 2;
  for (let i = Math.floor((D - cx) / span) - 1; i * span - D + cx < W + span; i++) {
    const x = i * span + 430 - D + cx;
    const blur = clamp(view.v / 900) * 10;
    g.fillRect(x - 6 - blur / 2, R.y - 30, 12 + blur, H);
    g.fillRect(x - 46, R.y + R.h * 0.1, 92, 7);
    g.fillRect(x - 34, R.y + R.h * 0.17, 68, 6);
    for (const [dy, sag] of [[0.09, 0.07], [0.1, 0.1], [0.17, 0.09]] as const) {
      g.beginPath();
      g.moveTo(x, R.y + R.h * dy);
      g.quadraticCurveTo(x + span / 2, R.y + R.h * (dy + sag * 2), x + span, R.y + R.h * dy);
      g.stroke();
    }
  }
  g.fillRect(0, R.y + R.h * 0.955, W, H);
}
