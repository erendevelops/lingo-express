// Starts the page: draws the phase that main says it is, and keeps main told that the page works.
import type { Snapshot } from '../shared/types.ts';
import { app, plain } from './bridge.ts';
import { announce, installPress } from './dom.ts';
import { calm, set, setDrawing, spring } from './motion.ts';
import { initRide, runRide, stopRide } from './lessons/lesson.ts';
import { note, part } from './lessons/parts.ts';
import { showEnding, stopCountdown } from './pages/ending.ts';
import { arrive, standAtStation, tickRide } from './pages/ride.ts';
import { showWelcome } from './pages/welcome.ts';
import { Scene } from './scene.ts';
import { initShell, keepSnapshot, openPage, redrawPage, relabel, showPages, type ShellContext } from './shell.ts';
import { setMuted, snd } from './sound.ts';
import { setUi } from './text/index.ts';

const root = document.documentElement;

/** The snapshot last drawn. */
let latest: Snapshot | undefined;

// The beat. A broken page stops beating, so that main lets go of a locked PC. Unlocked, main is not
// listening for it and nobody would load the page again before the next lock, so the page does that itself.

/** A page that breaks again this soon after loading itself again stays as it is. */
const RELOAD_EVERY_MS = 60_000;
const beats = setInterval(() => {
  root.dataset.beats = String(Number(root.dataset.beats ?? 0) + 1);
  void app.alive();
}, 1000);
let broken = false;
function broke() {
  if (broken) return;
  broken = true;
  root.dataset.broken = 'true';
  clearInterval(beats);
  if (latest?.locked === false) void reload();
}

/** Loads the page again, at most once a minute and never while locked: before that time, it waits for it. */
async function reload() {
  const wait = RELOAD_EVERY_MS - (Date.now() - Number(sessionStorage.getItem('reloaded')));
  if (wait > 0) return void setTimeout(() => void reload(), wait);
  // A lock may have come on since. Without an answer, the page cannot know and stays.
  const now = await app.snapshot().catch(() => undefined);
  if (now?.locked !== false) return void setTimeout(() => void reload(), RELOAD_EVERY_MS);
  sessionStorage.setItem('reloaded', String(Date.now()));
  location.reload();
}
addEventListener('error', (event) => {
  // The browser saying that a resize observer will hear of a change at the next frame: nothing is broken.
  if (event.message !== 'ResizeObserver loop completed with undelivered notifications.') broke();
});
addEventListener('unhandledrejection', broke);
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
const context: ShellContext = { scene, refresh, keep, depart: () => void depart(), endRide: () => void endRide(), go: openPage, redraw: redrawPage };
initShell(context);
/** Whether the ride now running has reached the screen. */
let entered = false;
initRide({
  scene,
  riding(s) {
    entered = true;
    latest = s;
    keepSnapshot(s);
    root.dataset.phase = 'riding';
  },
  endRide: () => void endRide(),
  refresh: (s) => void refresh(s),
});

let view: 'none' | 'welcome' | 'pages' | 'ride' | 'arriving' | 'ending' = 'none';
/** The snapshot that the pages now show. */
let shown = '';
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
  const now = JSON.stringify(s);
  if (view !== 'pages' || now !== shown) {
    view = 'pages';
    shown = now;
    showPages(s, falls ? 'today' : undefined);
  }
  root.dataset.phase = s.phase;
}

function render(s: Snapshot) {
  setUi(s.settings.ui);
  latest = s;
  keepSnapshot(s);
  theme(s);
  // In a ride its own button has the say over sound.
  if (view !== 'ride' && view !== 'arriving' && view !== 'ending') setMuted(!s.settings.sounds);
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
  // Whatever lesson is on screen ends here, with no answer.
  stopRide();
  if (view === 'ride' && s.phase === 'arrived') return void arrival();
  if (view === 'ending') return s.phase === 'arrived' ? undefined : leaveEnding();
  // Loaded again before the PC was opened.
  if (s.phase === 'arrived' && s.result!.opensPc) {
    standAtStation(s, scene);
    return ending();
  }
  today(s);
}

/** For a change that the page on screen made and shows already, such as a setting. */
function keep(s: Snapshot) {
  // A lock that came on meanwhile must still change the screen.
  if (s.phase !== latest!.phase || s.locked !== latest!.locked) return render(s);
  latest = s;
  shown = JSON.stringify(s);
  keepSnapshot(s);
  setMuted(!s.settings.sounds);
  // A change of language changes every word on screen, and what of the course the sidebar shows.
  if (setUi(s.settings.ui)) relabel();
}

async function refresh(next?: Snapshot) {
  const turn = ++asked;
  const s = next ?? (await app.snapshot());
  if (turn === asked) render(s);
}

/** Into the ride: after Depart, or when the page was loaded again. */
async function rejoin(fromToday = false) {
  view = 'ride';
  entered = false;
  let end: Snapshot;
  try {
    end = await runRide();
  } catch (error) {
    // A ride that was under way and cannot go on is a broken page, and is not caught here. Nor is there a
    // page to fall back to after a reload, and asking again would only go round.
    const text = document.querySelector('.notice p');
    if (entered) throw error;
    if (!fromToday || !text) return broke();
    view = 'pages';
    text.textContent = plain(error);
    announce(plain(error));
    return;
  }
  await refresh(end);
}

async function depart() {
  if (view === 'pages') await rejoin(true);
}

async function endRide() {
  let next: Snapshot;
  try {
    next = await app.endRide();
  } catch (error) {
    note(plain(error), latest!.line.manifest.lang);
    return announce(plain(error));
  }
  // A page that cannot then be drawn is broken, and is not caught here.
  await refresh(next);
}

/** The train pulls in, and the last sign says what the ride was about. */
async function arrival() {
  view = 'arriving';
  await arrive(latest!, scene);
  view = 'ride';
  if (latest!.phase !== 'arrived') return render(latest!);
  ending();
}

function ending() {
  view = 'ending';
  showEnding(latest!, { opened: () => refresh(), leave: leaveEnding });
  root.dataset.phase = 'arrived';
}

/** The large window shrinks back into Today's. */
function leaveEnding() {
  stopCountdown();
  const from = part('#win').getBoundingClientRect();
  setMuted(!latest!.settings.sounds);
  today(latest!);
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
