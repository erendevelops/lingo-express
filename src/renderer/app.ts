// Starts the page: draws the phase that main says it is, and keeps main told that the page works.
import type { Snapshot } from '../shared/types.ts';
import { app, plain } from './bridge.ts';
import { installPress } from './dom.ts';
import { calm, set, setDrawing, spring } from './motion.ts';
import { arrive, enterRide, tickRide } from './pages/ride.ts';
import { startCountdown, stopCountdown } from './pages/today.ts';
import { showWelcome } from './pages/welcome.ts';
import { Scene } from './scene.ts';
import { initShell, keepSnapshot, showPages, type ShellContext } from './shell.ts';
import { setMuted, snd } from './sound.ts';

const root = document.documentElement;

// The beat. Once anything is broken it stops for good, so that main lets go of the PC and loads the page again.

const beats = setInterval(() => void app.alive(), 1000);
const stopBeating = () => clearInterval(beats);
addEventListener('error', stopBeating);
addEventListener('unhandledrejection', stopBeating);
void app.alive();

// Input, told at most once a second.

let told = -Infinity;
function input() {
  const now = performance.now();
  if (now - told < 1000) return;
  told = now;
  root.dataset.activity = String(Number(root.dataset.activity ?? 0) + 1);
  void app.activity();
}
for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel']) addEventListener(type, input, { passive: true, capture: true });

// Screens

installPress();
const scene = new Scene(document.getElementById('scene') as HTMLCanvasElement);
const context: ShellContext = { scene, refresh, depart: () => void depart(), endRide: () => void endRide() };
initShell(context);

let view: 'none' | 'welcome' | 'pages' | 'ride' | 'arriving' = 'none';
/** The snapshot that the pages now show. */
let shown = '';
let latest: Snapshot;
let asked = 0;

function theme(s: Snapshot) {
  const t = s.line.manifest.theme;
  const tokens = { '--line': t.colour, '--line-press': t.press, '--paper': t.paper, '--paper-2': t.paper2, '--hatch': t.hatch, '--radius': `${t.radius}px` };
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value);
  root.dataset.scenery = t.scenery;
  scene.setTheme(t);
}

function today(s: Snapshot) {
  // A ride that falls due opens on Today, whatever page was being read.
  const falls = s.phase === 'due' && root.dataset.phase !== 'due';
  const opensPc = s.phase === 'arrived' && s.result!.opensPc;
  if (!opensPc) stopCountdown();
  const now = JSON.stringify(s);
  if (view !== 'pages' || now !== shown) {
    view = 'pages';
    shown = now;
    showPages(s, falls ? 'today' : undefined);
  }
  if (opensPc) startCountdown(context);
  root.dataset.phase = s.phase;
}

function render(s: Snapshot) {
  latest = s;
  keepSnapshot(s);
  theme(s);
  // In a ride the sidebar's button has the say over sound.
  if (view !== 'ride' && view !== 'arriving') setMuted(!s.settings.sounds);
  if (s.phase === 'welcome') {
    root.dataset.phase = s.phase;
    if (view === 'welcome') return;
    view = 'welcome';
    return showWelcome(s, { scene, theme, finished: render });
  }
  if (view === 'arriving') return;
  if (s.phase === 'riding') {
    if (view !== 'ride') void rejoin();
    return;
  }
  if (view === 'ride' && s.phase === 'arrived') return void arrival();
  today(s);
}

async function refresh(next?: Snapshot) {
  const turn = ++asked;
  const s = next ?? (await app.snapshot());
  if (turn === asked) render(s);
}

/** Into the ride: after Depart, or when the page was loaded again. `from` is Today's window. */
async function rejoin(from?: DOMRect) {
  view = 'ride';
  let start;
  try {
    start = await app.startRide();
  } catch (error) {
    // Main refused, so there is no ride to show. Say so, and draw what there is.
    const text = document.querySelector('.head p');
    view = text ? 'pages' : 'none';
    if (text) text.textContent = plain(error);
    else await refresh();
    return;
  }
  const s = await app.snapshot();
  latest = s;
  keepSnapshot(s);
  enterRide(s, start, { scene, from, endRide: context.endRide });
  root.dataset.phase = 'riding';
}

async function depart() {
  if (view === 'pages') await rejoin(document.querySelector('.hero')?.getBoundingClientRect());
}

async function endRide() {
  try {
    await refresh(await app.endRide());
  } catch (error) {
    const text = document.querySelector('#msg p');
    if (text) text.textContent = plain(error);
  }
}

/** The train pulls in, and the large window shrinks back into Today's. */
async function arrival() {
  view = 'arriving';
  const from = await arrive(latest, scene);
  view = 'ride';
  if (latest.phase !== 'arrived') return render(latest);
  today(latest);
  snd.good();
  const hero = document.querySelector<HTMLElement>('.hero');
  if (!hero || calm.matches) return;
  const box = hero.getBoundingClientRect();
  setTimeout(() => {
    set(hero, { o: 1, s: from.width / box.width, x: from.x + from.width / 2 - (box.left + box.width / 2), y: from.y + from.height / 2 - (box.top + box.height / 2) });
    spring(hero, { s: 1, x: 0, y: 0 }, 110, 18);
  }, 45);
}

app.on('changed', () => void refresh());
app.on('time-up', () => void refresh());
app.on('tick', ({ secondsLeft, held }) => {
  if (view === 'ride') tickRide(scene, secondsLeft, held);
});
app.on('shown', ({ shown: visible }) => setDrawing(visible));
setDrawing(true);
void refresh();
