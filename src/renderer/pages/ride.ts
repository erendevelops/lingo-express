// The ride's screen: one window as large as the screen, and under it only how far the train has got.
import type { RideStep, Snapshot } from '../../shared/types.ts';
import { h, svg } from '../dom.ts';
import { LEAVE_MS, moveOn, part } from '../lessons/parts.ts';
import { calm, spring } from '../motion.ts';
import type { Scene } from '../scene.ts';
import { showWindow } from '../shell.ts';
import { isMuted, setMuted, snd } from '../sound.ts';
import { t } from '../text/index.ts';
import { arrivalStation } from './today.ts';

export const CRUISE = 620;
const FIRST_LIGHT = 0.2;
const ARRIVED_PAUSE_MS = 350;
/** The window has grown to its size before the first sign comes in. */
export const GROW_MS = 420;

export interface Start { steps: RideStep[]; secondsLeft: number }

const clockTime = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

const SPEAKER = 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z';

function muteButton(): HTMLElement {
  const button = h('button', { type: 'button', class: 'icon', 'data-press': true, 'aria-label': t().shell.muteSounds });
  const paint = () => {
    const waves = isMuted() ? 'M16 9.5l5 5M21 9.5l-5 5' : 'M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11';
    button.replaceChildren(svg([SPEAKER, waves], { width: 2.4 }));
    button.setAttribute('aria-pressed', String(isMuted()));
  };
  button.onclick = () => {
    setMuted(!isMuted());
    paint();
  };
  paint();
  return button;
}

// The strip under the window

let total = 1;

/** Without `endRide`, the ride cannot be left. */
function drawProgress(endRide?: () => void) {
  const track = h('div', { class: 'track', 'aria-hidden': true }, h('i', { class: 'fill' }), h('i', { class: 'trip' }, h('i', { id: 'car' })));
  const timer = h('div', { class: 'clock', role: 'timer', 'aria-label': t().shell.timeLeft }, h('span'), h('b'));
  const end = endRide ? h('button', { type: 'button', class: 'textbtn leave', onclick: endRide }, t().shell.endRide) : null;
  part('#prog').replaceChildren(...[track, timer, muteButton(), end].filter((each) => each !== null));
}

/** The clock says how much is left, and only says more than that when `label` is given. */
export function paintClock(seconds: number | undefined, label = ''): void {
  if (!part('#prog .clock')) return;
  part('#prog .clock b').textContent = seconds === undefined ? '' : clockTime(Math.max(0, Math.ceil(seconds)));
  part('#prog .clock span').textContent = label;
}

/** `part` of the way, from 0 to 1. */
const paintTrack = (way: number) => part('#prog').style.setProperty('--way', String(Math.max(0, Math.min(1, way))));

const lightAt = (secondsLeft: number) => FIRST_LIGHT + (1 - FIRST_LIGHT) * (1 - secondsLeft / total);

/** Today's parts make way. Its window is hidden at once: the large one starts in the same place. */
function leavePage() {
  const hero = document.querySelector<HTMLElement>('.page .hero');
  if (hero) hero.style.visibility = 'hidden';
  document.querySelectorAll<HTMLElement>('.page > *').forEach((el, i) => spring(el, { o: 0, y: i ? 40 : -30 }, 200, 24));
}

/** The empty window, for a ride or for its end. */
function openWindow(scene: Scene, light: number, speed: number) {
  scene.settle(light, speed);
  scene.show(part('#scene') as HTMLCanvasElement, part('#win'));
}

/** Shows the ride's screen, for the lessons to fill. `from` is the small window on Today, which grows into the large one. */
export function enterRide(s: Snapshot, start: Start, o: { scene: Scene; endRide(): void; from?: DOMRect }): void {
  const { scene, from } = o;
  total = s.settings.minutes * 60;
  showWindow();
  drawProgress(s.locked ? undefined : o.endRide);
  paintClock(start.secondsLeft);
  paintTrack(1 - start.secondsLeft / total);
  scene.hold(false);
  openWindow(scene, from ? 0.36 : lightAt(start.secondsLeft), from ? 150 : CRUISE);
  if (from) {
    leavePage();
    snd.depart();
    scene.growFrom(from);
    scene.light(lightAt(start.secondsLeft));
  }
  scene.cruise(CRUISE);
}

export function tickRide(scene: Scene, secondsLeft: number, held: boolean): void {
  paintClock(secondsLeft, held ? t().shell.waiting : '');
  paintTrack(1 - secondsLeft / total);
  scene.light(lightAt(secondsLeft));
  scene.hold(held);
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, calm.matches ? 0 : ms));

/** Leaves the last sign behind and slows into the station. */
export async function arrive(s: Snapshot, scene: Scene): Promise<void> {
  drawProgress();
  paintClock(undefined, t().shell.arriving);
  paintTrack(1);
  scene.hold(false);
  moveOn(scene);
  await wait(LEAVE_MS);
  scene.light(1);
  const stopped = scene.arriveAt(arrivalStation(s));
  scene.revealReading();
  await stopped;
  await wait(ARRIVED_PAUSE_MS);
}

/** The window at the station with no ride before it, as after the page was loaded again. */
export function standAtStation(s: Snapshot, scene: Scene): void {
  showWindow();
  drawProgress();
  paintTrack(1);
  openWindow(scene, 1, 0);
  scene.stopAt(arrivalStation(s));
}
