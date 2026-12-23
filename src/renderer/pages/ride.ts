// The ride's screen: the window grown large, the steps in the sidebar, and the arrival.
import type { RideStep, Snapshot } from '../../shared/types.ts';
import { button, courseText, h } from '../dom.ts';
import { calm, set, spring } from '../motion.ts';
import type { Scene } from '../scene.ts';
import { showRide, type RideSidebar } from '../shell.ts';
import { snd } from '../sound.ts';
import { arrivalStation, nextStop } from './today.ts';

const CRUISE = 620;
const FIRST_LIGHT = 0.2;
const ARRIVED_PAUSE_MS = 500;

let ride: { sidebar: RideSidebar; steps: number; total: number } | undefined;

const lightAt = (secondsLeft: number, total: number) => FIRST_LIGHT + (1 - FIRST_LIGHT) * (1 - secondsLeft / total);
const part = (selector: string) => document.querySelector<HTMLElement>(selector)!;

function say(title: (string | HTMLElement)[], text: string) {
  const heading = h('h1', { tabindex: -1 }, ...title);
  part('#msg').replaceChildren(h('div', {}, heading, h('p', {}, text)));
  heading.focus({ preventScroll: true });
}

export interface Start { steps: RideStep[]; secondsLeft: number }

/** Today's parts make way. Its window is hidden at once: the large one starts in the same place. */
function leavePage() {
  const hero = document.querySelector<HTMLElement>('.page .hero');
  if (hero) hero.style.visibility = 'hidden';
  document.querySelectorAll<HTMLElement>('.page > *').forEach((el, i) => spring(el, { o: 0, y: i ? 40 : -30 }, 200, 24));
}

/** Shows the ride. `from` is the small window on Today, which grows into the large one. */
export function enterRide(s: Snapshot, start: Start, o: { scene: Scene; endRide(): void; from?: DOMRect }): void {
  const { scene, from } = o;
  const destination = nextStop(s.line)?.name ?? s.line.stops.at(-1)!.name;
  const groups = [...new Set(start.steps.map((step) => step.group))];
  const total = s.settings.minutes * 60;
  const sidebar = showRide(groups, destination, s.locked);
  ride = { sidebar, steps: groups.length, total };
  sidebar.time(start.secondsLeft, false);

  const win = part('#win');
  // PLACEHOLDER: Task 9 puts the exercises here. Until then a free ride can be ended, and a locked one ends by time.
  const note = s.locked ? 'This ride ends when the time is up.' : 'This ride can be ended whenever you like.';
  const end = s.locked ? null : button('End Ride', { onclick: o.endRide });
  win.replaceChildren(h('div', { class: 'placeholder' }, h('strong', {}, 'Lessons are not built yet.'), h('p', {}, note), end));
  part('#sill').replaceChildren();

  if (from) {
    leavePage();
    snd.depart();
    scene.settle(0.36, 150);
    scene.show(part('#scene') as HTMLCanvasElement, win);
    scene.growFrom(from);
    scene.light(lightAt(start.secondsLeft, total));
    set(win, { o: 0 });
    setTimeout(() => spring(win, { o: 1 }, 120, 20), calm.matches ? 0 : 380);
  } else {
    scene.settle(lightAt(start.secondsLeft, total), CRUISE);
    scene.show(part('#scene') as HTMLCanvasElement, win);
    set(win, { o: 1 });
  }
  scene.cruise(CRUISE);
  say(['On the way to ', courseText('span', destination, s.line.manifest.lang), '.'], 'Sit back. The line in the sidebar shows what is coming.');
}

export function tickRide(scene: Scene, secondsLeft: number, held: boolean): void {
  if (!ride) return;
  ride.sidebar.time(secondsLeft, held);
  scene.light(lightAt(secondsLeft, ride.total));
  scene.cruise(held ? 0 : CRUISE);
}

/** Slows into the station, and says where the large window was, for Today's to grow out of. */
export async function arrive(s: Snapshot, scene: Scene): Promise<DOMRect> {
  const station = arrivalStation(s);
  const win = part('#win');
  ride?.sidebar.at(ride.steps);
  ride?.sidebar.time(0, false);
  ride?.sidebar.arriving();
  win.replaceChildren();
  const name = courseText('span', station.text, s.line.manifest.lang);
  if (s.result!.early) say(['Time to stop.'], 'Your place is saved.');
  else if (s.result!.reached.length) say(['Arriving at ', name, '.'], 'Your stop is next.');
  else say(['Pulling in.'], 'Your place is saved.');
  scene.light(1);
  const stopped = scene.arriveAt(station);
  scene.revealReading();
  await stopped;
  await new Promise((resolve) => setTimeout(resolve, calm.matches ? 0 : ARRIVED_PAUSE_MS));
  ride = undefined;
  return win.getBoundingClientRect();
}
