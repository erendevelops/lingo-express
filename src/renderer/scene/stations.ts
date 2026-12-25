// Station platforms and their signs: a white sign with a vending machine among the paddies,
// a blue tiled sign under an arcade among the olives, a cream board under an iron canopy in the meadows.
import type { View } from './landscape.ts';
import { clamp, css, mix, mixRgb, rnd, type Rgb } from './palette.ts';

export interface Station { text: string; reading?: string; before?: string; after?: string }
/** A station on the line. `shown` is when its reading came up, in seconds. */
export interface Placed extends Station { x: number; shown?: number }

const SIGN_FONT = '"BIZ UDGothic","Yu Gothic UI",sans-serif';
const TYPE_FONT = 'Bahnschrift,"Segoe UI",sans-serif';

/** Sets the font at this size, or smaller where the text would be wider than `width`. */
function fit(g: CanvasRenderingContext2D, text: string, weight: number, size: number, family: string, width: number) {
  g.font = `${weight} ${size}px ${family}`;
  const wide = g.measureText(text).width;
  if (wide > width) g.font = `${weight} ${(size * width) / wide}px ${family}`;
}

function halt(view: View, station: Placed, X: number, line: string, now: number, calm: boolean) {
  const { g, R, time } = view;
  const h = R.h;
  const foot = R.y + h;
  const top = foot - h * 0.17;
  const L = X - 1300;
  const night = 1 - clamp(time / 0.6);
  const slab: Rgb = [mix(178, 78, night), mix(184, 88, night), mix(180, 116, night)];
  const dark: Rgb = [mix(58, 22, night), mix(72, 30, night), mix(68, 52, night)];
  // The canopy
  g.fillStyle = css(dark);
  g.fillRect(L, R.y - 30, 2600, h * 0.075 + 30);
  for (let i = -3; i <= 3; i++) if (i) g.fillRect(X + i * 392 - 9, R.y, 18, h);
  if (night > 0.1) {
    g.fillStyle = `rgba(255,236,186,${0.95 * night})`;
    for (let i = -6; i <= 6; i++) g.fillRect(X + i * 196 - 48, R.y + h * 0.075, 96, 5);
  }
  // The vending machine
  const vx = X + 520;
  const vh = h * 0.42;
  const vw = vh * 0.52;
  g.fillStyle = '#c9302a';
  g.fillRect(vx, top - vh + 4, vw, vh);
  g.fillStyle = `rgba(255,250,226,${mix(0.75, 1, night)})`;
  g.fillRect(vx + vw * 0.1, top - vh * 0.9, vw * 0.8, vh * 0.5);
  for (let i = 0; i < 12; i++) {
    g.fillStyle = ['#2f7d5b', '#d99a1e', '#3b6ea8', '#a63a2f'][i % 4]!;
    g.fillRect(vx + vw * (0.17 + (i % 4) * 0.18), top - vh * (0.85 - (i >> 2) * 0.155), vw * 0.1, vh * 0.1);
  }
  // A bench and the platform
  g.fillStyle = css(dark);
  g.fillRect(X - 690, top - h * 0.1, 190, 9);
  g.fillRect(X - 675, top - h * 0.1, 9, h * 0.11);
  g.fillRect(X - 524, top - h * 0.1, 9, h * 0.11);
  g.fillStyle = css(slab);
  g.fillRect(L, top, 2600, h);
  g.fillStyle = line;
  g.fillRect(L, top + h * 0.055, 2600, h * 0.032);
  g.fillStyle = css(dark);
  g.fillRect(L, top + h * 0.125, 2600, h);

  // The sign
  const w = Math.min(R.w * 0.58, Math.max(h * 1.04, Math.min(h * 1.36, 430)));
  const sh = Math.min(w * 0.5, h * 0.56);
  const x = X - w / 2;
  const y = top - sh - h * 0.07;
  g.fillStyle = css(dark);
  g.fillRect(x + w * 0.14, y, 11, top - y);
  g.fillRect(x + w * 0.86 - 11, y, 11, top - y);
  g.fillStyle = '#fff';
  g.beginPath();
  g.roundRect(x, y, w, sh, 4);
  g.fill();
  g.fillStyle = line;
  g.fillRect(x, y + sh * 0.74, w, sh * 0.2);
  g.fillStyle = '#0d1a16';
  g.fillRect(X - sh * 0.1, y + sh * 0.74, sh * 0.2, sh * 0.2);
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  fit(g, station.text, 700, sh * ([...station.text].length > 1 ? 0.36 : 0.5), SIGN_FONT, w * 0.9);
  g.fillText(station.text, X, y + sh * 0.5);
  if (station.shown !== undefined) {
    const f = calm ? 1 : clamp((now - station.shown) * 5);
    fit(g, station.reading ?? '', 600, sh * 0.13, TYPE_FONT, w * 0.9);
    g.save();
    g.translate(X, y + sh * 0.645);
    g.scale(1, f);
    g.fillText(station.reading ?? '', 0, 0);
    g.restore();
  } else {
    g.fillStyle = '#6d7774';
    g.fillRect(X - sh * 0.16, y + sh * 0.635, sh * 0.32, 4);
    g.fillStyle = '#0d1a16';
  }
  g.textAlign = 'left';
  fit(g, station.before ?? '', 700, sh * 0.14, SIGN_FONT, w * 0.36);
  g.fillText(station.before ?? '', x + w * 0.05, y + sh * 0.89);
  g.textAlign = 'right';
  fit(g, station.after ?? '', 700, sh * 0.14, SIGN_FONT, w * 0.36);
  g.fillText(station.after ?? '', x + w * 0.95, y + sh * 0.89);
}

function arcade(view: View, station: Placed, X: number, line: string) {
  const { g, R, time } = view;
  const h = R.h;
  const top = R.y + h - h * 0.17;
  const L = X - 1300;
  const night = 1 - clamp(time / 0.6);
  const tint = (day: Rgb, dusk: Rgb) => css(mixRgb(day, dusk, night));
  const dark = tint([48, 58, 66], [18, 24, 44]);
  const width = 1180;
  const bx = X - width / 2;
  const bt = R.y + h * 0.27;
  g.fillStyle = tint([250, 246, 236], [104, 108, 150]);
  g.fillRect(bx, bt, width, top - bt);
  // The tiled roof
  g.fillStyle = tint([196, 90, 58], [78, 44, 72]);
  g.beginPath();
  g.moveTo(bx - 34, bt + 3);
  g.lineTo(bx + 24, bt - h * 0.1);
  g.lineTo(bx + width - 24, bt - h * 0.1);
  g.lineTo(bx + width + 34, bt + 3);
  g.fill();
  g.fillStyle = tint([164, 68, 42], [58, 32, 58]);
  for (let x = bx - 20; x < bx + width + 20; x += 17) g.fillRect(x, bt - 4, 9, 7);
  const aw = 88;
  const ah = h * 0.36;
  for (let i = 0; i < 8; i++) {
    const x = bx + 38 + i * 145;
    g.fillStyle = night > 0.3 ? '#f0c878' : tint([70, 88, 100], [40, 44, 80]);
    g.beginPath();
    g.moveTo(x, top);
    g.lineTo(x, top - ah + aw / 2);
    g.arc(x + aw / 2, top - ah + aw / 2, aw / 2, Math.PI, 0);
    g.lineTo(x + aw, top);
    g.fill();
  }
  g.fillStyle = tint([214, 208, 194], [92, 94, 128]);
  g.fillRect(L, top, 2600, h);
  g.fillStyle = line;
  g.fillRect(L, top + h * 0.055, 2600, h * 0.032);
  g.fillStyle = dark;
  g.fillRect(L, top + h * 0.125, 2600, h);
  // Orange trees in pots
  for (const x of [X - 470, X + 470, X + 760, X - 760]) {
    const r = h * 0.1;
    g.fillStyle = tint([176, 84, 54], [78, 48, 70]);
    g.fillRect(x - r * 0.5, top - r * 0.75, r, r * 0.8);
    g.fillStyle = dark;
    g.fillRect(x - 4, top - r * 2, 8, r * 1.4);
    g.fillStyle = tint([56, 112, 62], [30, 54, 74]);
    g.beginPath();
    g.arc(x, top - r * 2.5, r, 0, 7);
    g.fill();
    g.fillStyle = tint([240, 142, 40], [150, 100, 90]);
    for (let i = 0; i < 7; i++) {
      g.beginPath();
      g.arc(x + (rnd(i + 2) - 0.5) * r * 1.4, top - r * 2.5 + (rnd(i + 12) - 0.5) * r * 1.4, r * 0.12, 0, 7);
      g.fill();
    }
  }
  // The sign
  const w = Math.min(R.w * 0.5, Math.max(h * 0.96, Math.min(h * 1.2, 400)));
  const sh = w * 0.42;
  const x = X - w / 2;
  const y = top - sh - h * 0.07;
  g.fillStyle = dark;
  g.fillRect(x + w * 0.1, y - 14, 7, top - y + 14);
  g.fillRect(x + w * 0.9 - 7, y - 14, 7, top - y + 14);
  g.fillStyle = '#fff';
  g.beginPath();
  g.roundRect(x - 5, y - 5, w + 10, sh + 10, sh * 0.2);
  g.fill();
  g.fillStyle = '#1d4f86';
  g.beginPath();
  g.roundRect(x, y, w, sh, sh * 0.17);
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(x + 9, y + 9, w - 18, sh - 18, sh * 0.11);
  g.stroke();
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const reading = station.shown === undefined ? undefined : station.reading;
  fit(g, station.text, 600, sh * 0.42, TYPE_FONT, w * 0.8);
  g.fillText(station.text, X, y + sh * (reading ? 0.55 : 0.64));
  if (!reading) return;
  fit(g, reading, 500, sh * 0.16, TYPE_FONT, w * 0.8);
  g.fillText(reading, X, y + sh * 0.78);
}

function canopy(view: View, station: Placed, X: number, line: string) {
  const { g, R, time } = view;
  const h = R.h;
  const top = R.y + h - h * 0.17;
  const L = X - 1300;
  const night = 1 - clamp(time / 0.6);
  const tint = (day: Rgb, dusk: Rgb) => css(mixRgb(day, dusk, night));
  const iron = tint([36, 74, 62], [16, 30, 42]);
  const cream = tint([250, 244, 226], [132, 126, 150]);
  // The brick building, its courses and its tall windows
  const width = 1040;
  const bx = X - width / 2;
  const bt = R.y + h * 0.2;
  g.fillStyle = tint([92, 100, 116], [42, 42, 70]);
  g.beginPath();
  g.moveTo(bx - 26, bt + 2);
  g.lineTo(bx + 46, bt - h * 0.085);
  g.lineTo(bx + width - 46, bt - h * 0.085);
  g.lineTo(bx + width + 26, bt + 2);
  g.fill();
  g.fillStyle = tint([178, 92, 68], [74, 44, 66]);
  g.fillRect(bx, bt, width, top - bt);
  g.fillStyle = tint([160, 78, 56], [64, 36, 58]);
  for (let y = bt + 16; y < top; y += 18) g.fillRect(bx, y, width, 2);
  for (let i = 0; i < 6; i++) {
    const x = bx + 62 + i * 168;
    const w = 76;
    g.fillStyle = cream;
    g.fillRect(x - 8, bt + h * 0.13, w + 16, h * 0.34);
    g.fillStyle = night > 0.3 ? '#ffd884' : tint([122, 156, 168], [40, 46, 78]);
    g.fillRect(x, bt + h * 0.145, w, h * 0.31);
    g.fillStyle = cream;
    g.fillRect(x + w / 2 - 2, bt + h * 0.145, 4, h * 0.31);
    g.fillRect(x, bt + h * 0.29, w, 4);
  }
  // The canopy with its wooden fringe, on iron columns
  g.fillStyle = iron;
  g.fillRect(L, R.y - 30, 2600, h * 0.09 + 30);
  for (let i = -3; i <= 3; i++) {
    if (!i) continue;
    const x = X + i * 392;
    g.fillRect(x - 6, R.y, 12, h);
    g.fillRect(x - 11, top - h * 0.05, 22, h * 0.05);
    g.beginPath();
    g.moveTo(x - 62, R.y + h * 0.09);
    g.quadraticCurveTo(x, R.y + h * 0.1, x, R.y + h * 0.21);
    g.quadraticCurveTo(x, R.y + h * 0.1, x + 62, R.y + h * 0.09);
    g.fill();
  }
  g.fillStyle = cream;
  g.beginPath();
  for (let x = L; x < L + 2600; x += 26) {
    g.moveTo(x + 2, R.y + h * 0.085);
    g.lineTo(x + 2, R.y + h * 0.11);
    g.lineTo(x + 13, R.y + h * 0.13);
    g.lineTo(x + 24, R.y + h * 0.11);
    g.lineTo(x + 24, R.y + h * 0.085);
  }
  g.fill();
  // Baskets of flowers
  for (const x of [X - 520, X + 520, X - 260 * 3.4, X + 260 * 3.4]) {
    const r = h * 0.05;
    const y = R.y + h * 0.27;
    g.fillStyle = iron;
    g.fillRect(x - 1, R.y + h * 0.1, 2, y - R.y - h * 0.1);
    g.fillStyle = tint([62, 122, 66], [30, 54, 74]);
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
    for (let i = 0; i < 14; i++) {
      g.fillStyle = i % 3 ? tint([232, 96, 128], [140, 76, 110]) : cream;
      g.beginPath();
      g.arc(x + (rnd(i + 3) - 0.5) * r * 1.9, y + (rnd(i + 23) - 0.6) * r * 1.7, r * 0.16, 0, 7);
      g.fill();
    }
  }
  // The platform
  g.fillStyle = tint([190, 186, 176], [80, 84, 114]);
  g.fillRect(L, top, 2600, h);
  g.fillStyle = line;
  g.fillRect(L, top + h * 0.055, 2600, h * 0.032);
  g.fillStyle = iron;
  g.fillRect(L, top + h * 0.125, 2600, h);
  // The board
  const w = Math.min(R.w * 0.56, Math.max(h * 1.02, Math.min(h * 1.3, 430)));
  const sh = w * 0.34;
  const x = X - w / 2;
  const y = top - sh - h * 0.1;
  g.fillStyle = iron;
  for (const post of [x + w * 0.12, x + w * 0.88 - 10]) g.fillRect(post, y - 12, 10, top - y + 12);
  g.beginPath();
  g.roundRect(x - 9, y - 9, w + 18, sh + 18, 10);
  g.fill();
  g.fillStyle = '#fff8e6';
  g.beginPath();
  g.roundRect(x, y, w, sh, 4);
  g.fill();
  g.fillStyle = '#17332b';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const reading = station.shown === undefined ? undefined : station.reading;
  fit(g, station.text, 700, sh * 0.46, TYPE_FONT, w * 0.86);
  g.fillText(station.text, X, y + sh * (reading ? 0.56 : 0.66));
  if (!reading) return;
  fit(g, reading, 500, sh * 0.19, TYPE_FONT, w * 0.8);
  g.fillText(reading, X, y + sh * 0.83);
}

export function drawStation(view: View, station: Placed, line: string, now: number, calm: boolean): void {
  const X = view.R.x + view.R.w / 2 + station.x - view.D;
  if (X < -2200 || X > view.W + 2200) return;
  if (view.scenery === 'olives') arcade(view, station, X, line);
  else if (view.scenery === 'meadows') canopy(view, station, X, line);
  else halt(view, station, X, line, now, calm);
}
